import { readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';

const [target, metafilePath] = process.argv.slice(2);
const MAX_STATIC_BYTES = 700_000;

if (!['app', 'admin'].includes(target) || !metafilePath) {
	throw new Error(
		'Usage: node scripts/verify-browser-bundle.mjs <app|admin> <browser-stats.json>',
	);
}

const resolvedMetafilePath = resolve(metafilePath);
const metafile = JSON.parse(await readFile(resolvedMetafilePath, 'utf8'));
const outputEntries = Object.entries(metafile.outputs);
const entry = outputEntries.find(
	([, output]) => output.entryPoint === `santashop-${target}/src/main.ts`,
);
if (!entry) throw new Error(`Missing ${target} main entry point.`);

const allInputs = collectInputs(Object.keys(metafile.outputs), metafile.outputs);
const firestore = [...allInputs].filter(isFirestoreInput);
const fullClient = firestore.filter((path) => !/\/firestore\/(?:dist\/)?lite\//.test(path));
if (fullClient.length) {
	throw new Error(`Full Firestore detected in ${target}:\n${fullClient.join('\n')}`);
}
if (!firestore.length) throw new Error(`Firestore Lite is missing from ${target}.`);

const staticOutputs = collectStaticOutputs(entry[0], metafile.outputs);
const staticInputs = collectInputs(staticOutputs, metafile.outputs);
const forbiddenInitialInputs = [...staticInputs].filter(
	(inputPath) =>
		isFirestoreInput(inputPath) ||
		inputPath.includes('@firebase/webchannel-wrapper') ||
		(target === 'admin' && (isStorageInput(inputPath) || inputPath.includes('/re2js/'))),
);
if (forbiddenInitialInputs.length) {
	throw new Error(
		`The ${target} initial graph contains deferred dependencies:\n${forbiddenInitialInputs.join('\n')}`,
	);
}

if (target === 'admin') {
	const staticBytes = [...staticOutputs].reduce(
		(total, outputPath) => total + metafile.outputs[outputPath].bytes,
		0,
	);

	if (staticBytes > MAX_STATIC_BYTES) {
		throw new Error(
			`The admin initial static graph is ${staticBytes.toLocaleString()} bytes; the limit is ${MAX_STATIC_BYTES.toLocaleString()} bytes.`,
		);
	}

	const storageInputs = [...allInputs].filter(isStorageInput);
	if (storageInputs.length > 0) {
		throw new Error(
			`The admin bundle contains unused Firebase Storage code:\n${storageInputs.join('\n')}`,
		);
	}

	console.log(
		`Admin initial static graph: ${staticBytes.toLocaleString()} bytes across ${staticOutputs.size} JavaScript outputs.`,
	);
}

await unlink(resolvedMetafilePath);
console.log(`${target} uses only Firestore Lite.`);

function collectStaticOutputs(entryPath, outputs) {
	const visited = new Set();
	const pending = [entryPath];

	while (pending.length > 0) {
		const outputPath = pending.pop();
		if (!outputPath || visited.has(outputPath)) {
			continue;
		}

		const output = outputs[outputPath];
		if (!output) {
			throw new Error(
				`Missing imported output in metafile: ${outputPath}`,
			);
		}

		visited.add(outputPath);
		for (const imported of output.imports ?? []) {
			if (imported.kind !== 'dynamic-import') {
				pending.push(imported.path);
			}
		}
	}

	return visited;
}

function collectInputs(outputPaths, outputs) {
	return new Set(
		[...outputPaths].flatMap((outputPath) =>
			Object.keys(outputs[outputPath]?.inputs ?? {}),
		),
	);
}

function isFirestoreInput(inputPath) {
	return /(?:^|\/)@?firebase\/(?:compat\/)?firestore(?:-compat)?\//.test(inputPath);
}

function isStorageInput(inputPath) {
	return (
		inputPath.includes('@firebase+storage') ||
		inputPath.includes('@firebase/storage') ||
		inputPath.includes('firebase/storage')
	);
}
