const { readFileSync } = require('node:fs');
const { basename } = require('node:path');

// Release checks read JSON captured by the workflow. Keep their command-line
// contract independent of the credentials and tools used to collect the files.
function verifyJsonFiles(files, verify) {
	try {
		const [, script, ...paths] = process.argv;
		if (files.some((_, i) => !paths[i])) {
			const usage = files.map((file) => `<${file}.json>`).join(' ');
			throw new Error(`Usage: node scripts/${basename(script)} ${usage}`);
		}
		const inputs = files.map((_, i) => JSON.parse(readFileSync(paths[i], 'utf8')));
		console.log(verify(...inputs));
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}

module.exports = { verifyJsonFiles };
