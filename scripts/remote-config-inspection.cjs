const { getToken, requireProject } = require('./remote-config.cjs');
const { FUNCTION_PROJECT_IDS, getModePrefix } = require('../config.functions.cjs');

function deploymentAccounts(projectId, env = process.env) {
	requireProject(projectId);
	const prefix = getModePrefix(projectId === FUNCTION_PROJECT_IDS.test ? 'test' : 'prod');
	const account = (role) => env[`${prefix}_SANTASHOP_REMOTE_CONFIG_${role.toUpperCase()}_SERVICE_ACCOUNT`] ||
		`remote-config-${role}@${projectId}.iam.gserviceaccount.com`;
	return {
		reader: account('reader'),
		publisher: account('publisher'),
		signup: env[`${prefix}_SANTASHOP_FUNCTIONS_SERVICE_ACCOUNT`]?.trim(),
	};
}

function hasUnconditionalRole(policy, member, role) {
	return policy.bindings?.some((binding) =>
		!binding.condition && binding.role === role && binding.members?.includes(member),
	) ?? false;
}

function publicBinding(binding) {
	return binding.members?.some((member) => member === 'allUsers' || member === 'allAuthenticatedUsers');
}

async function inspectionClient(projectId, label) {
	requireProject(projectId);
	const headers = { Authorization: `Bearer ${await getToken()}`, 'x-goog-user-project': projectId };
	return async (url, body) => {
		const options = body ? {
			method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
		} : { headers };
		const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
		if (!response.ok)
			throw new Error(`${label} inspection failed: HTTP ${response.status} from ${new URL(url).hostname}.`);
		return response.json();
	};
}

module.exports = { deploymentAccounts, hasUnconditionalRole, publicBinding, inspectionClient };
