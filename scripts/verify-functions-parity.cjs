const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { verifyJsonFiles } = require('./verify-functions-input.cjs');

const TEST_HELPERS_MARKER = '// ------------------------------------- TEST HELPER FUNCTIONS';
const byId = (left, right) => left < right ? -1 : Number(left > right);

const sourceFunctionIds = (source, loadTest = process.env.SANTASHOP_LOAD_TEST_MODE === 'true') =>
	[...source.split(TEST_HELPERS_MARKER, 1)[0].matchAll(/^export const ([A-Za-z0-9_]+)\s*=/gm)]
		.map((match) => match[1])
		.filter((id) => loadTest || id !== 'emailIsolationProbe')
		.sort(byId);

function deployedFunctionIds(output) {
	const parsed = typeof output === 'string' ? JSON.parse(output) : output;
	const functions = Array.isArray(parsed) ? parsed : parsed?.result;
	if (!Array.isArray(functions)) throw new Error('Firebase Functions list output did not contain a result array.');
	return functions.map((entry) => entry.id).filter(Boolean).sort(byId);
}

function compareFunctionIds(expected, actual) {
	// Each production export corresponds to exactly one deployed function.
	const missing = new Set(expected);
	const unexpected = actual.filter((id) => !missing.delete(id));
	return { missing: [...missing], unexpected };
}

function verifyFunctionsParity(source, firebaseOutput) {
	const expected = sourceFunctionIds(source);
	const { missing, unexpected } = compareFunctionIds(expected, deployedFunctionIds(firebaseOutput));
	if (missing.length || unexpected.length) {
		throw new Error([
			'Live Firebase Functions do not match the production source exports.',
			`Missing: ${missing.join(', ') || 'none'}`,
			`Unexpected: ${unexpected.join(', ') || 'none'}`,
		].join('\n'));
	}
	return expected;
}

module.exports = { compareFunctionIds, deployedFunctionIds, sourceFunctionIds, verifyFunctionsParity };

if (require.main === module) {
	verifyJsonFiles(['firebase-functions-list'], (output) => {
		const source = readFileSync(join(__dirname, '../santashop-functions/src/index.ts'), 'utf8');
		const ids = verifyFunctionsParity(source, output);
		return `Verified ${ids.length} production Functions; live inventory matches source.`;
	});
}
