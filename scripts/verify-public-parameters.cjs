const { verifyJsonFiles } = require('./verify-functions-input.cjs');
const {
	PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY, jsonParameter, jsonDefault, parsePublicParametersJson,
} = require('../santashop-models/src/lib/remote-config.ts');

const findManagedParameter = (template) => jsonParameter(
	template, PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY,
	`Remote Config must contain exactly one ${PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY} parameter.`,
);

const verifyPublicParameters = (input) => {
	const template = input?.template ?? input;
	if (!template || typeof template !== 'object' || Array.isArray(template))
		throw new Error('Expected a Remote Config client template.');
	return {
		settings: parsePublicParametersJson(jsonDefault(findManagedParameter(template))),
		version: String(template.version?.versionNumber ?? ''),
	};
};

module.exports = { findManagedParameter, verifyPublicParameters };

if (require.main === module) {
	verifyJsonFiles(['remote-config-template'], (template) => {
		const { version } = verifyPublicParameters(template);
		return `Verified complete Remote Config public settings (version ${version || 'candidate'}).`;
	});
}
