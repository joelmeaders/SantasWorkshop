const fs = require('node:fs');
const path = require('node:path');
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
	try {
		if (!process.argv[2])
			throw new Error(
				'Usage: node scripts/verify-public-parameters.cjs <remote-config-template.json>',
			);
		const result = verifyPublicParameters(
			JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), 'utf8')),
		);
		console.log(
			`Verified complete Remote Config public settings (version ${result.version || 'candidate'}).`,
		);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}
