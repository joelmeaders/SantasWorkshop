import { randomUUID, randomBytes } from 'node:crypto';
import { runGit } from '../git.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
	PROJECT,
	TARGETS,
	assertProject,
	assertRunId,
	checkInFixture,
	onsiteFixture,
} from './config.mjs';
import { GoogleClient, firestoreBase, encodeFields, query } from './google.mjs';
import { requireIsolation } from './isolation.mjs';
import { discoverConfiguration, createAppCheckSession } from './preflight.mjs';
import { CustomerApi } from './customer.mjs';
import { RunJournal, arrivals, delay } from './metrics.mjs';
import { costCeiling, enforceBudget, instanceEvidence } from './monitor.mjs';
import { document, verifyRun } from './verify.mjs';
import {
	collectResourceEvidence,
	METRIC_SETTLE_MS,
	resourceObservationEnd,
} from './resources.mjs';

const option = (name) => {
	const index = process.argv.indexOf(name);
	return index < 0 ? undefined : process.argv[index + 1];
};
const command = process.argv[2];
const skipSmoke = process.argv.includes('--skip-smoke');
if (skipSmoke && command !== 'run')
	throw new Error('--skip-smoke is supported only by the full run command.');
assertProject(option('--project'));
const client = new GoogleClient(PROJECT);
const runId =
	option('--run-id') ??
	`load-${new Date()
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d{3}/, '')}-${randomBytes(4).toString('hex')}`;
assertRunId(runId);
const directory = resolve('artifacts/load', runId);
mkdirSync(directory, { recursive: true });
const journalPath = resolve(directory, 'events.jsonl');
const journal = new RunJournal(journalPath);
let monitorTimer;
let monitorWork;
let appCheck;
let fixtureIndex = 0;
let slotId = `${runId}-slot`;
const started = Date.now();
let configuration;
let proof;

function fixture() {
	const id = `fixture-${String(++fixtureIndex).padStart(5, '0')}`;
	return {
		id,
		firstName: 'LoadQA',
		lastName: 'Fixture',
		zipCode: '80202',
		emailAddress: `${runId}-${id}@example.invalid`,
		password: `Load1!${randomBytes(16).toString('hex')}`,
	};
}

async function checkIsolation() {
	const next = await requireIsolation(client, await client.identityToken());
	if (proof && next.fingerprint !== proof.fingerprint)
		throw new Error('Deployed revisions changed during the run.');
	journal.record({ type: 'isolation', ...next.report });
	journal.isolationExpiresAt = Date.now() + 120_000;
	return next;
}

async function monitor() {
	try {
		await checkIsolation();
		await appCheck?.refresh();
		const cost = costCeiling(proof.snapshot, (Date.now() - started) / 1000);
		journal.record({ type: 'cost-estimate', ...cost });
		enforceBudget(cost);
		try {
			journal.record({
				type: 'instances',
				...(await instanceEvidence(client, proof.snapshot)),
			});
		} catch (error) {
			if (
				Date.now() - started < 300_000 &&
				error.message ===
					'Cloud Run instance monitoring returned no evidence.'
			)
				journal.record({
					type: 'monitoring-warmup',
					reason: 'Waiting for the first application samples; five-minute limit.',
				});
			else throw error;
		}
	} catch (error) {
		journal.stop(error.message);
	}
}

async function verifyResources(verification) {
	const endTime = resourceObservationEnd(verification.checkedAt);
	journal.record({
		type: 'resource-metrics-wait',
		endTime,
		settleMs: METRIC_SETTLE_MS,
	});
	while (Date.now() < Date.parse(endTime) + METRIC_SETTLE_MS) {
		journal.assertRunning();
		await delay(15_000);
	}
	const names = new Set(
		proof.snapshot.functions.map((fn) => fn.name.split('/').at(-1)),
	);
	const required = new Set(
		journal.events
			.filter(
				(event) =>
					event.type === 'request' &&
					event.ok &&
					names.has(event.operation),
			)
			.map((event) => event.operation),
	);
	if (verification.completedRegistrations) {
		required.add('sendNewRegistrationEmails');
		// Customer Functions also fetch settings through this shared dependency.
		required.add('publicParametersGateway');
	}
	if (verification.expectedSlots)
		required.add('scheduledDateTimeSlotCounters');
	const report = await collectResourceEvidence(
		client,
		proof.snapshot.functions,
		{
			startTime: new Date(started).toISOString(),
			endTime,
			requiredFunctions: [...required].sort((a, b) => a < b ? -1 : Number(a > b)),
		},
	);
	saveReport('resources', report);
	journal.record({
		type: 'resource-verification',
		passed: report.passed,
		requiredFunctions: report.requiredFunctions,
		problems: report.problems,
	});
	if (!report.passed || !report.metricsSettled)
		throw new Error(
			'Function resource verification failed. See resources.json.',
		);
}

function saveReport(name, report) {
	writeFileSync(resolve(directory, `${name}.json`), JSON.stringify(report, null, 2));
}

async function verifySavedRun() {
	if (!option('--run-id')) throw new Error('Verification requires an existing --run-id.');
	journal.events = readFileSync(journalPath, 'utf8').trim().split('\n')
		.filter(Boolean).map(line => JSON.parse(line));
	const header = journal.events.find(event => event.type === 'run');
	if (!header || header.project !== PROJECT || header.runId !== runId)
		throw new Error('Run manifest identity mismatch.');

	slotId = header.slotId;
	const result = await verifyRun(client, journal, slotId, { waitMs: 0 });
	saveReport('verification', result);
	if (!result.passed) process.exitCode = 1;
}

async function verifyAppCheckEnforcement() {
	const unverified = new CustomerApi(configuration.config, () => '', journal);
	try {
		await unverified.call('app-check-negative', 'newAccount', {}, undefined, {
			expectedCodes: ['UNAUTHENTICATED'],
		});
	} catch (error) {
		if (error.code === 'UNAUTHENTICATED') return;
		throw error;
	}
	throw new Error('Missing App Check was not rejected.');
}

async function startRun() {
	if (option('--run-id'))
		throw new Error('New runs generate a fresh ID; use verify for existing runs.');
	const commitSha = runGit(['rev-parse', 'HEAD']).trim();
	if (runGit(['status', '--porcelain']).trim())
		throw new Error('Commit the reviewed harness before a hosted run.');

	journal.record({
		type: 'run', commitSha, project: PROJECT, runId, slotId, targets: TARGETS,
		startedAt: new Date(started).toISOString(), mode: command, smokeSkipped: skipSmoke,
		browserAppCheckProvider: 'registered-test-debug', revisionFingerprint: proof.fingerprint,
	});
	appCheck = await createAppCheckSession(client, configuration.config, runId, journal);
	await appCheck.refresh();
	const api = new CustomerApi(configuration.config, () => appCheck.token(), journal);
	await verifyAppCheckEnforcement();
	const fields = encodeFields({
		id: slotId, programYear: configuration.year,
		dateTime: new Date(`${configuration.year}-12-12T18:00:00Z`),
		maxSlots: 10000, enabled: true, slotsReserved: 0,
	});
	await client.request(`${firestoreBase}/dateTimeSlots?documentId=${slotId}`, {
		method: 'POST', body: { fields },
	});

	process.on('SIGINT', () => journal.stop('Operator interrupted the run.'));
	process.on('SIGTERM', () => journal.stop('Process termination requested.'));
	monitorTimer = setInterval(() => {
		monitorWork ??= monitor().finally(() => {
			monitorWork = undefined;
		});
	}, 60_000);
	return api;
}

async function smokeJourneys(api) {
	const completed = [];
	if (skipSmoke) {
		journal.record({
			type: 'smoke-skipped',
			reason: 'Operator selected --skip-smoke after prior browser validation.',
		});
		return completed;
	}

	const { browserSmoke } = await import('./browser-smoke.mjs');
	for (let index = 0; index < TARGETS.smoke; index++) {
		const account = fixture();
		const journey = { phase: 'browser-smoke', index };
		journal.record({ type: 'journey-attempt', ...journey });
		await browserSmoke(configuration.config, account, slotId, configuration.year,
			journal, directory, appCheck.browserDebugToken);
		journal.record({ type: 'journey-complete', ...journey });
		const session = await api.signIn('smoke-verification', account);
		completed.push(await api.readRegistration('smoke-verification', session));
	}
	return completed;
}

async function prepare(api, phase) {
	const account = fixture();
	const session = await api.prepare(phase, account, slotId, configuration.year);
	return { account, session };
}

function offer(phase, { count, durationMs }, work) {
	return arrivals(journal, phase, count, durationMs, work);
}

async function signupJourneys(api, completed) {
	const finish = async (phase, { account, session }) => {
		completed.push(await api.complete(phase, account, session));
	};
	const signups = (phase, target) => offer(phase, target, async () =>
		finish(phase, await prepare(api, phase)));

	await signups('calibration', TARGETS.calibration);
	await monitor();
	journal.assertRunning();
	// The main load needs current instance data even if smoke is still warming up.
	journal.record({ type: 'instances', ...(await instanceEvidence(client, proof.snapshot)) });
	const projection = costCeiling(proof.snapshot, (Date.now() - started) / 1000, 3600);
	journal.record({ type: 'calibration-budget', ...projection });
	enforceBudget(projection, true);

	await signups('signup-sustained', TARGETS.signup);
	for (let i = 1; i <= TARGETS.signupBurst.repetitions; i++) {
		await signups(`signup-burst-${i}`, TARGETS.signupBurst);
		await delay(TARGETS.drainMs);
	}

	const cluster = [];
	for (let i = 0; i < TARGETS.signupCluster.count; i++)
		cluster.push(await prepare(api, 'cluster-preparation'));
	await offer('signup-cluster', TARGETS.signupCluster, index => finish('signup-cluster', cluster[index]));
}

async function staffSessions(api) {
	const staff = [];
	const roles = ['admin', 'checkin'];
	for (let i = 0; i < TARGETS.staff.sessions; i++) {
		const { account } = await prepare(api, 'staff-preparation');
		await client.request(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
			method: 'POST',
			body: { localId: account.uid, customAttributes: JSON.stringify({ roles }) },
		});
		journal.record({ type: 'staff-claims', uid: account.uid, roles });
		staff.push(await api.signIn('staff-preparation', account));
	}
	return staff;
}

function scan(api, phase, registration, session) {
	return api.call(phase, 'resolveRegistrationScan', {
		code: registration.qrcode, inputMethod: 'manual',
	}, session);
}

async function requireEligible(api, phase, registration, session) {
	const result = await scan(api, phase, registration, session);
	if (result.disposition !== 'eligible' || result.registration.uid !== registration.uid)
		throw new Error(phase === 'staff-cluster-preparation'
			? 'Cluster registration is not eligible.' : 'Unexpected scan disposition.');
	return registration;
}

async function checkIn(api, session, phase, operation, registration) {
	const onsite = operation === 'onSiteRegistration';
	const intent = { phase, uid: registration.uid, onsite, edit: operation === 'checkInWithEdit' };
	if (onsite) intent.emailAddress = registration.emailAddress;
	journal.record({ type: 'checkin-intent', ...intent });
	const data = onsite ? registration : { registration, inputMethod: 'manual' };
	const coupons = await api.call(phase, operation, data, session);
	if (coupons !== 3) throw new Error('Expected three coupons.');

	let uid = registration.uid;
	if (onsite) {
		const matches = await query(client, 'onsiteregistrations', [
			['emailAddress', 'EQUAL', registration.emailAddress],
		]);
		if (matches.length !== 1) throw new Error('On-site registration is missing or duplicated.');
		uid = matches[0].id;
	}
	const original = await document(client, `checkins/${uid}`);
	journal.record({
		type: 'checkin-completed', ...intent, uid, coupons, originalCheckInAt: original?.checkInDateTime,
	});
}

async function duplicateScans(api, staff, registration) {
	const phase = 'duplicate-scans';
	let accepted = 0;
	await Promise.all(staff.map(async session => {
		const { disposition } = await scan(api, phase, registration, session);
		if (disposition.startsWith('duplicate-')) return;
		if (disposition !== 'eligible') throw new Error('Unexpected duplicate scan disposition.');
		try {
			const coupons = await api.call(phase, 'checkIn', {
				registration: checkInFixture(configuration.year, registration), inputMethod: 'manual',
			}, session, { expectedCodes: ['ALREADY_EXISTS'] });
			if (coupons !== 3) throw new Error('Duplicate coupon count is invalid.');
			accepted++;
		} catch (error) {
			if (error.code !== 'ALREADY_EXISTS') throw error;
		}
	}));
	if (accepted !== 1) throw new Error('Concurrent scans did not produce exactly one check-in.');
	const { uid } = registration;
	const original = await document(client, `checkins/${uid}`);
	journal.record({
		type: 'checkin-completed', phase, uid, coupons: 3, originalCheckInAt: original.checkInDateTime,
	});
}

async function staffJourneys(api, completed) {
	const staff = await staffSessions(api);
	let next = 0;
	const checkIns = (phase, target, cluster) => offer(phase, target, async index => {
		journal.assertRunning();
		const session = staff[index % staff.length];
		const mix = phase === 'staff-sustained';
		if (mix && index % 11 === 0) {
			const family = onsiteFixture(configuration.year, runId, slotId, fixture());
			return checkIn(api, session, phase, 'onSiteRegistration', family);
		}
		const registration = cluster ? cluster[index]
			: await requireEligible(api, phase, completed[next++], session);
		const edit = mix && index % 11 === 1;
		const family = checkInFixture(configuration.year, registration, edit);
		return checkIn(api, session, phase, edit ? 'checkInWithEdit' : 'checkIn', family);
	});
	await checkIns('staff-sustained', TARGETS.staff);
	await checkIns('staff-minute', TARGETS.checkinBurst);

	// Scan before the one-second cluster so only check-in writes are timed.
	const cluster = [];
	for (let i = 0; i < TARGETS.checkinCluster.count; i++) {
		cluster.push(await requireEligible(api, 'staff-cluster-preparation', completed[next++], staff[i]));
	}
	await checkIns('staff-cluster', TARGETS.checkinCluster, cluster);
	await duplicateScans(api, staff, completed[next]);
}

async function interruptCompletion(api, session, mutationId) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 50);
	try {
		await api.call('interruption', 'completeRegistration', { mutationId }, session, {
			signal: controller.signal, expectedCodes: ['AbortError'],
		});
	} catch (error) {
		if (error.name === 'AbortError') return;
		throw error;
	} finally {
		clearTimeout(timer);
	}
	throw new Error('The planned client interruption did not occur; recovery coverage is incomplete.');
}

async function recoverInterruption(api) {
	const { account, session } = await prepare(api, 'interruption-preparation');
	const mutationId = randomUUID();
	const intent = { phase: 'interruption', uid: account.uid, mutationId };
	journal.record({ type: 'completion-intent', ...intent, fixture: account.id });
	await interruptCompletion(api, session, mutationId);
	journal.record({ type: 'fault-injected', ...intent });
	await api.complete('interruption-recovery', account, session, mutationId);
}

async function verifyJourneys(completedJourneys) {
	await monitor();
	journal.assertRunning();
	const verification = await verifyRun(client, journal, slotId);
	if (!verification.passed)
		throw new Error(command === 'smoke' ? 'Smoke business verification failed.' : 'Business verification failed.');
	await verifyResources(verification);
	if (command === 'smoke') {
		journal.record({
			type: 'smoke-acceptance', passed: true, completedJourneys, calibrationAndLoadRun: false,
			browserAppCheckProvider: 'registered-test-debug', recaptchaAttestationVerified: false,
		});
		return;
	}

	const slow = journal.summary().some(item =>
		!item.operation.startsWith('interruption/') &&
		(item.unexpectedErrors || item.underTwoSecondsFraction < 0.99));
	if (slow) throw new Error('One or more operations failed the 99% under two seconds gate.');
	journal.record({
		type: 'acceptance', passed: true, sesDeliveryVerified: false, productionAcceptanceVerified: false,
	});
}

async function main() {
	if (command === 'verify') return verifySavedRun();
	if (!['preflight', 'smoke', 'run'].includes(command))
		throw new Error('Use preflight, smoke, run, or verify with --project santas-workshop-test.');

	proof = await checkIsolation();
	configuration = await discoverConfiguration(client, proof.snapshot);
	journal.record({
		type: 'preflight', year: configuration.year, remoteConfigVersion: configuration.remoteConfigVersion,
	});
	if (command === 'preflight') return;

	const api = await startRun();
	const completed = await smokeJourneys(api);
	if (command === 'run') {
		await signupJourneys(api, completed);
		await staffJourneys(api, completed);
		await recoverInterruption(api);
	}
	await verifyJourneys(completed.length);
}

try {
	await main();
} catch (error) {
	journal.stop(error.message);
	if (error.report) journal.record({ type: 'isolation', ...error.report });
	console.error(error.message);
	process.exitCode = 1;
	if (
		['run', 'smoke'].includes(command) &&
		journal.events.some((event) => event.type === 'account-intent')
	) {
		try {
			await verifyRun(client, journal, slotId);
		} catch (verificationError) {
			journal.record({
				type: 'verification-error',
				reason: verificationError.message,
			});
		}
	}
} finally {
	clearInterval(monitorTimer);
	await monitorWork;
	const lastEvent = type => journal.events.findLast(event => event.type === type);
	saveReport('summary', {
		runId, project: PROJECT, stopped: journal.stopReason ?? lastEvent('stop')?.reason ?? null,
		latestVerificationPassed: lastEvent('verification')?.passed ?? null,
		latestResourceVerificationPassed: lastEvent('resource-verification')?.passed ?? null,
		operations: journal.summary(), sesDeliveryVerified: false, productionAcceptanceVerified: false,
	});
	console.log(`Evidence: ${directory}`);
}
