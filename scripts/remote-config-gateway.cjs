const { deploymentAccounts, hasUnconditionalRole, publicBinding, inspectionClient } = require('./remote-config-inspection.cjs');
const { assertSettingsGateway } = require('../santashop-models/src/lib/remote-config.ts');

const GATEWAY_FUNCTION = 'publicParametersGateway';
const REGION = 'us-central1';
const GATEWAY_CONSUMERS = ['newAccount', 'completeRegistration', 'saveDraftChild', 'deleteDraftChild', 'setDraftAppointment', 'undoRegistration', 'changeRegistrationDateTime', 'getWaitingListState', 'setWaitingListMembership', 'previewWaitingListCampaign', 'startWaitingListCampaign', 'resumeWaitingListCampaign', 'waitingListEmailWorker'];
const gatewayReader = (projectId, env) => deploymentAccounts(projectId, env).reader;

const assessGateway = (projectId, fn, policy, env = process.env, service) => {
	const { reader, signup } = deploymentAccounts(projectId, env);
	const problems = [];
	const expectedName = `projects/${projectId}/locations/${REGION}/functions/${GATEWAY_FUNCTION}`;
	if (fn.name !== expectedName || fn.state !== 'ACTIVE') problems.push('The settings gateway must be ACTIVE in the exact target project.');
	const config = fn.serviceConfig ?? {};
	if (config.maxInstanceCount !== 2 || config.maxInstanceRequestConcurrency !== 80) problems.push('Settings gateway requires maxInstanceCount=2 and concurrency=80.');
	if (config.serviceAccountEmail !== reader) problems.push('Settings gateway runtime identity does not match the configured reader.');
	let url;
	try {
		url = new URL(config.uri);
		assertSettingsGateway(url);
	} catch { problems.push('Settings gateway requires the canonical HTTPS Cloud Run URI.'); }
	const invoker = `serviceAccount:${reader}`;
	const signupInvoker = signup ? `serviceAccount:${signup}` : undefined;
	const allowedInvokers = [invoker, signupInvoker].filter(Boolean);
	if (!signup) problems.push('Settings gateway requires an explicitly configured signup runtime identity.');
	const bindings = policy.bindings ?? [];
	if (!hasUnconditionalRole(policy, invoker, 'roles/run.invoker')) problems.push('Settings gateway must grant its reader service account unconditional Run Invoker.');
	if (signupInvoker && !hasUnconditionalRole(policy, signupInvoker, 'roles/run.invoker')) problems.push('Settings gateway must grant its configured signup runtime unconditional Run Invoker.');
	if (bindings.some(publicBinding)) problems.push('Settings gateway must not have a public IAM binding.');
	if (bindings.some(binding => binding.role === 'roles/run.invoker' && binding.members?.some(member => !allowedInvokers.includes(member)))) problems.push('Settings gateway has an unexpected invoker; review access before release.');
	if (!service || service.name !== config.service || service.uri !== config.uri) problems.push('The live Cloud Run service must match the discovered gateway.');
	if (service) {
		if (service.invokerIamDisabled === true) problems.push('Settings gateway IAM permission checks are disabled.');
		if (service.defaultUriDisabled === true) problems.push('Settings gateway canonical URI is disabled.');
		if (service.reconciling === true || service.terminalCondition?.state !== 'CONDITION_SUCCEEDED') problems.push('The gateway Cloud Run service has not reached a ready state.');
		const serviceScaling = service.scaling ?? {};
		if (serviceScaling.scalingMode === 'MANUAL' || serviceScaling.scalingMode === 'SCALING_MODE_MANUAL' || serviceScaling.manualInstanceCount !== undefined) problems.push('Settings gateway must use automatic Cloud Run service scaling.');
		if (service.template?.scaling?.maxInstanceCount !== 2 || service.template?.maxInstanceRequestConcurrency !== 80 || service.template?.serviceAccount !== reader) problems.push('Live gateway revision settings do not match the two-instance reader contract.');
		const traffic = service.traffic ?? [];
		if (traffic.length && (traffic.length !== 1 || traffic[0].percent !== 100 || traffic[0].tag || (traffic[0].type !== 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST' && traffic[0].revision !== service.latestReadyRevision))) problems.push('Settings gateway traffic must target only the latest ready revision without extra tagged revisions.');
	}
	return { projectId, gatewayUri: url?.origin, problems };
};

const inspectGateway = async (projectId, env = process.env, verifyConsumers = false) => {
	const read = await inspectionClient(projectId, 'Settings gateway');
	const fn = await read(`https://cloudfunctions.googleapis.com/v2/projects/${projectId}/locations/${REGION}/functions/${GATEWAY_FUNCTION}`);
	const service = fn.serviceConfig?.service;
	const expectedPrefix = `projects/${projectId}/locations/${REGION}/services/`;
	if (typeof service !== 'string' || !service.startsWith(expectedPrefix) || !/^[a-z][a-z0-9-]*$/.test(service.slice(expectedPrefix.length))) throw new Error('Gateway service does not belong to the target project and region.');
	const [policy, liveService] = await Promise.all([
		read(`https://run.googleapis.com/v2/${service}:getIamPolicy`),
		read(`https://run.googleapis.com/v2/${service}`),
	]);
	const result = assessGateway(projectId, fn, policy, env, liveService);
	if (verifyConsumers) {
		const consumers = await Promise.all(GATEWAY_CONSUMERS.map(id => read(`https://cloudfunctions.googleapis.com/v2/projects/${projectId}/locations/${REGION}/functions/${id}`)));
		result.problems.push(...assessConsumers(projectId, consumers, result.gatewayUri, env));
	}
	return result;
};

const assessConsumers = (projectId, functions, gatewayUri, env = process.env) => {
	const { reader, signup } = deploymentAccounts(projectId, env);
	return GATEWAY_CONSUMERS.flatMap((id) => {
		const expectedName = `projects/${projectId}/locations/${REGION}/functions/${id}`;
		const fn = functions.find((item) => item.name === expectedName);
		const account = id === 'newAccount' ? signup : reader;
		const config = fn?.serviceConfig;
		if (account && gatewayUri && fn?.state === 'ACTIVE' &&
			config?.serviceAccountEmail === account && config.environmentVariables?.SANTASHOP_REMOTE_CONFIG_GATEWAY_URL === gatewayUri)
			return [];
		return [`Consumer ${id} is not ACTIVE with the exact gateway URI and expected runtime identity.`];
	});
};

module.exports = { GATEWAY_FUNCTION, GATEWAY_CONSUMERS, REGION, gatewayReader, assessGateway, assessConsumers, inspectGateway };
