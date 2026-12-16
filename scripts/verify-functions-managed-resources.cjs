const { FUNCTION_SCHEDULES } = require('../config.functions.cjs');
const { verifyJsonFiles } = require('./verify-functions-input.cjs');

const SCHEDULED_FUNCTIONS = [...Object.keys(FUNCTION_SCHEDULES), 'scheduledRegistrationReview']
	.sort((left, right) => left.localeCompare(right, 'en'));
const TASK_FUNCTION = 'ownerOperationWorker';
const TASK_FUNCTIONS = { [TASK_FUNCTION]: 3, waitingListEmailWorker: 5 };
const EVENT_FUNCTIONS = {
	sendNewRegistrationEmails: {
		type: 'google.cloud.firestore.document.v1.created',
		document: 'tmp_registrationemails/{docId}',
	},
	captureRegistrationReviewChange: {
		type: 'google.cloud.firestore.document.v1.written',
		document: 'registrations/{registrationId}',
	},
	sendRegistrationReviewEmail: {
		type: 'google.cloud.firestore.document.v1.created',
		document:
			'registrationReviewSeasons/{season}/cases/{caseId}/actions/{actionId}/email/{jobId}',
	},
};

const resourceId = ({ name }) => String(name || '').split('/').at(-1);

function assertEqual(actual, expected, message) {
	if (actual !== expected) throw new Error(`${message}: expected ${expected}, received ${actual}`);
}

function managedById(items, expected, label) {
	const byId = new Map(items.map((item) => [resourceId(item), item]));
	if (items.length !== expected.length || expected.some((id) => !byId.has(id))) {
		throw new Error(`Firebase-managed ${label} do not match the expected set: expected ${expected}, received ${items.map(resourceId)}`);
	}
	return byId;
}

function verifyJob(job, functionName, { region, project, schedules, timeZone }) {
	const name = resourceId(job);
	const schedule = functionName === 'scheduledRegistrationReview' ? '0 2 * * *' : schedules[functionName];
	assertEqual(job.state, 'ENABLED', `${name} state`);
	assertEqual(job.schedule, schedule, `${name} schedule`);
	assertEqual(job.timeZone, timeZone, `${name} time zone`);

	const http = job.httpTarget;
	if (!http?.uri) throw new Error(`${name} is missing its HTTP target.`);
	const url = new URL(http.uri);
	const alias = `https://${region}-${project}.cloudfunctions.net/${functionName}`;
	const run = url.hostname.startsWith(`${functionName.toLowerCase()}-`) &&
		url.hostname.endsWith('.a.run.app') && url.pathname === '/';
	if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash ||
		(!run && url.href !== alias)) {
		throw new Error(`${name} has an unexpected HTTP target: ${http.uri}`);
	}
	assertEqual(http.httpMethod, 'POST', `${name} HTTP method`);
	assertEqual(new URL(http.oidcToken?.audience || '').href, url.href, `${name} OIDC audience`);
}

function verifyQueues(taskQueues) {
	const queues = managedById(
		taskQueues.filter((queue) => Object.hasOwn(TASK_FUNCTIONS, resourceId(queue))),
		Object.keys(TASK_FUNCTIONS), 'Cloud Tasks queues',
	);
	for (const [name, queue] of queues) {
		assertEqual(queue.state, 'RUNNING', `${name} state`);
		assertEqual(Number(queue.rateLimits?.maxConcurrentDispatches), 1, `${name} maximum concurrent dispatches`);
		assertEqual(Number(queue.rateLimits?.maxDispatchesPerSecond), 1, `${name} maximum dispatches per second`);
		assertEqual(Number(queue.retryConfig?.maxAttempts), TASK_FUNCTIONS[name], `${name} maximum attempts`);
	}
	return queues.size;
}

function verifyTriggers({ eventarcTriggers, project, region }) {
	const managed = eventarcTriggers.filter((trigger) => trigger.labels?.['goog-managed-by'] === 'cloudfunctions');
	const events = Object.entries(EVENT_FUNCTIONS);
	assertEqual(managed.length, events.length, 'Cloud Functions-managed Eventarc trigger count');
	for (const [name, expected] of events) {
		const destination = `projects/${project}/locations/${region}/functions/${name}`;
		const triggers = managed.filter((trigger) => trigger.destination?.cloudFunction === destination);
		assertEqual(triggers.length, 1, `${name} destination count`);
		const filters = Object.fromEntries((triggers[0].eventFilters || []).map(({ attribute, value }) => [attribute, value]));
		assertEqual(filters.type, expected.type, `${name} event type`);
		assertEqual(filters.document, expected.document, `${name} document filter`);
	}
	return managed.length;
}

function verifyManagedResources(input) {
	const jobId = (name) => `firebase-schedule-${name}-${input.region}`;
	const jobs = managedById(
		input.schedulerJobs.filter((job) => resourceId(job).startsWith('firebase-schedule-')),
		SCHEDULED_FUNCTIONS.map(jobId), 'Cloud Scheduler jobs',
	);
	for (const name of SCHEDULED_FUNCTIONS) verifyJob(jobs.get(jobId(name)), name, input);
	return {
		schedulerJobs: jobs.size,
		taskQueues: verifyQueues(input.taskQueues),
		eventarcTriggers: verifyTriggers(input),
	};
}

function requiredEnvironment(name) {
	const value = process.env[name];
	if (!value) throw new Error(`Missing required environment variable ${name}.`);
	return value;
}

module.exports = { EVENT_FUNCTIONS, SCHEDULED_FUNCTIONS, TASK_FUNCTION, TASK_FUNCTIONS, verifyManagedResources };

if (require.main === module) {
	verifyJsonFiles(['scheduler', 'tasks', 'eventarc'], (schedulerJobs, taskQueues, eventarcTriggers) => {
		const { schedulerJobs: jobs, taskQueues: queues, eventarcTriggers: triggers } = verifyManagedResources({
			schedulerJobs, taskQueues, eventarcTriggers,
			project: requiredEnvironment('SANTASHOP_FIREBASE_PROJECT'),
			region: requiredEnvironment('SANTASHOP_FUNCTION_REGION'),
			timeZone: requiredEnvironment('SANTASHOP_TIME_ZONE'),
			schedules: Object.fromEntries(Object.entries(FUNCTION_SCHEDULES).map(([name, key]) => [name, requiredEnvironment(key)])),
		});
		return `Verified ${jobs} Scheduler jobs, ${queues} task queue, and ${triggers} Eventarc trigger.`;
	});
}
