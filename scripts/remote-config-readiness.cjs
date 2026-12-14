const { requireProject, fetchSnapshot } = require('./remote-config.cjs');
const { deploymentAccounts, hasUnconditionalRole, publicBinding, inspectionClient } = require('./remote-config-inspection.cjs');
const { verifyPublicParameters } = require('./verify-public-parameters.cjs');
const { readEmailSending } = require('./email-sending.cjs');
const { loadLocalEnvFiles } = require('../config.functions.cjs');

// Each of the two private gateway instances polls at most six times/minute.
// Budget 24 for four overlapping instances during replacement and leave 36
// for cold starts and owner tools. Email senders independently read once per
// three minutes (including failures): 10 normal instances, 20 during replacement.
// A simultaneous email cold start plus gateway polling uses 44 reads/minute.
// The quota gate remains 60; other public-settings consumers use the gateway.
// This budget is valid only with the deployed gateway checks in the release flow.
const REQUIRED_TEMPLATE_READS_PER_MINUTE = 60;
const runtimeRoles = [
	'roles/cloudconfig.viewer',
	'roles/datastore.user',
	'roles/logging.logWriter',
];

const assessReadiness = (
	projectId,
	metrics,
	policy,
	bucketPolicy,
	env = process.env,
) => {
	const accounts = deploymentAccounts(projectId, env);
	const problems = [];
	const metric = metrics.metrics?.find(
		(item) =>
			item.metric === 'firebaseremoteconfig.googleapis.com/read_requests',
	);
	const limit = metric?.consumerQuotaLimits?.find(
		(item) => item.unit === '1/min/{project}',
	);
	const quota = Number(
		limit?.quotaBuckets?.find(
			(bucket) =>
				!bucket.dimensions ||
				Object.keys(bucket.dimensions).length === 0,
		)?.effectiveLimit,
	);
	if (!Number.isFinite(quota) || quota < REQUIRED_TEMPLATE_READS_PER_MINUTE)
		problems.push(
			`Template-read quota is ${Number.isFinite(quota) ? quota : 'unknown'}/minute; at least ${REQUIRED_TEMPLATE_READS_PER_MINUTE}/minute is required before release.`,
		);
	const bindings = policy.bindings ?? [];
	if (bindings.some((binding) => binding.role === 'roles/run.invoker' && publicBinding(binding)))
		problems.push('Project-level public Run Invoker would expose the private settings gateway.');

	function checkAccount(name, member, roles) {
		for (const role of roles) {
			if (!hasUnconditionalRole(policy, member, role)) problems.push(`${name} account requires ${role}.`);
		}
		// A conditional grant cannot prove required access, but still counts as a potential excess privilege.
		if (bindings.some((binding) => binding.members?.includes(member) && !roles.includes(binding.role)))
			problems.push(`${name} account has unexpected project roles; review its permissions before release.`);
	}

	const reader = `serviceAccount:${accounts.reader}`;
	checkAccount('Reader', reader, runtimeRoles);
	checkAccount('Publisher', `serviceAccount:${accounts.publisher}`, ['roles/cloudconfig.admin', 'roles/logging.logWriter']);
	if (!hasUnconditionalRole(bucketPolicy, reader, 'roles/storage.objectUser'))
		problems.push(
			'Reader account requires unconditional Storage Object User on the QR bucket for cancellation QR replacement; this gate cannot verify conditional access.',
		);
	return {
		projectId,
		templateReadsPerMinute: quota,
		requiredTemplateReadsPerMinute: REQUIRED_TEMPLATE_READS_PER_MINUTE,
		problems,
	};
};

const main = async () => {
	const preflight = process.argv[4] === '--preflight';
	const consumers = process.argv[4] === '--consumers';
	if (
		process.argv[2] !== '--project' ||
		(process.argv.length !== 4 &&
			!(process.argv.length === 5 && (preflight || consumers)))
	)
		throw new Error(
			'Usage: node scripts/remote-config-readiness.cjs --project <projectId> [--preflight|--consumers]',
		);
	const projectId = requireProject(process.argv[3]);
	loadLocalEnvFiles();
	const request = await inspectionClient(projectId, 'Readiness');
	const [metrics, policy, bucketPolicy, snapshot] = await Promise.all([
		request(`https://serviceusage.googleapis.com/v1beta1/projects/${projectId}/services/firebaseremoteconfig.googleapis.com/consumerQuotaMetrics?view=FULL`),
		request(`https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}:getIamPolicy`, {
			options: { requestedPolicyVersion: 3 },
		}),
		request(`https://storage.googleapis.com/storage/v1/b/${projectId}.appspot.com/iam?optionsRequestedPolicyVersion=3`),
		fetchSnapshot(projectId),
	]);
	const result = assessReadiness(projectId, metrics, policy, bucketPolicy);
	const { reader, publisher } = deploymentAccounts(projectId);
	for (const email of [reader, publisher]) {
		const account = await request(
			`https://iam.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(email)}`,
		);
		if (account.email !== email || account.disabled === true)
			result.problems.push(
				`Required service account ${email} is missing or disabled.`,
			);
	}
	try {
		verifyPublicParameters(snapshot);
	} catch (error) {
		result.problems.push(error.message);
	}
	try {
		readEmailSending(snapshot.template);
	} catch (error) {
		result.problems.push(error.message);
	}
	result.phase = preflight
		? 'quota-and-identity-preflight-only'
		: 'deployed-gateway-readiness';
	if (!preflight) {
		try {
			const { inspectGateway } = require('./remote-config-gateway.cjs');
			const gateway = await inspectGateway(
				projectId,
				process.env,
				consumers,
			);
			result.gatewayUri = gateway.gatewayUri;
			result.problems.push(...gateway.problems);
		} catch (error) {
			result.problems.push(error.message);
		}
	}
	console.log(JSON.stringify(result, null, 2));
	if (result.problems.length) process.exitCode = 1;
};

module.exports = { assessReadiness, REQUIRED_TEMPLATE_READS_PER_MINUTE };
if (require.main === module)
	main().catch((error) => {
		console.error(error.message);
		process.exitCode = 1;
	});
