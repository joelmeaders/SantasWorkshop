import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { ADMIN_REVIEW_CALLABLES } from './verify-admin-hosted-callables.mjs';

const HASHED_BUNDLE_SOURCE = '**/*-????????*.@(css|js)';
const IMMUTABLE_CACHE_CONTROL = 'public,max-age=31536000,immutable';
const STATIC_CACHE_CONTROL = 'public,max-age=3600';
// Deployed clients call these functions on the Hosting origin. Emulator E2E calls Functions directly.
const SAME_ORIGIN_CALLABLES = {
	'santashop-app': ['getShopperAccessStatus', 'requestPasswordReset'],
	'santashop-admin': [
		'callableGetShopperAccess',
		'checkInTiming',
		'callableSetShopperAccess',
		'requestPasswordReset',
		...ADMIN_REVIEW_CALLABLES,
	],
};
const STATIC_CACHE_SOURCES = new Set([
	'**/assets/**',
	'**/svg/**',
	'**/*.@(avif|eot|gif|ico|jpeg|jpg|otf|png|ttf|webp|woff|woff2)',
]);

async function readJson(file) {
	return JSON.parse(await readFile(file, 'utf8'));
}

function verifyRoutes({ target, rewrites }, callables) {
	const fallback = rewrites.findIndex(({ source }) => source === '**');
	for (const name of callables) {
		const index = rewrites.findIndex(({ source }) => source === '/' + name);
		assert.ok(index >= 0 && index < fallback, `${target}: /${name} must route to Functions before the SPA fallback`);
		assert.equal(rewrites[index].function?.functionId, name);
		assert.equal(rewrites[index].function?.region, 'us-central1');
	}
}

function verifyHeaders({ target, headers }) {
	const rules = headers.flatMap((definition, index) =>
		definition.headers
			.filter(({ key }) => key.toLowerCase() === 'cache-control')
			.map(({ value }) => ({ source: definition.source, value, index })),
	);
	function position(source, policy) {
		const rule = rules.find((candidate) => candidate.source === source);
		assert.equal(rule?.value, policy, `${target}: expected ${policy} for ${source}`);
		return rule.index;
	}
	const baseline = position('**', 'no-cache');
	const immutable = position(HASHED_BUNDLE_SOURCE, IMMUTABLE_CACHE_CONTROL);
	for (const source of STATIC_CACHE_SOURCES) {
		const index = position(source, STATIC_CACHE_CONTROL);
		assert.ok(index > baseline && index < immutable,
			`${target}: static asset rule for ${source} must sit between baseline and immutable rules`);
	}
	for (const rule of rules) {
		if (rule.value === IMMUTABLE_CACHE_CONTROL)
			assert.equal(rule.source, HASHED_BUNDLE_SOURCE, `${target}: only content-hashed CSS and JS can be immutable`);
	}
}

function verifyShell(assetGroups, file, generated) {
	const shell = assetGroups?.find(({ name }) => name === 'app-shell');
	assert.ok(shell, `${file}: app-shell asset group is required`);
	const files = generated ? shell.urls : shell.resources.files;
	assert.ok(files?.includes('/index.html'), `${file}: app-shell must include /index.html`);
	const main = generated ? files.some((url) => /^\/main(?:-[^/]+)?\.js$/.test(url)) : files.includes('/main*.js');
	const styles = generated ? files.some((url) => /^\/styles(?:-[^/]+)?\.css$/.test(url)) : files.includes('/styles*.css');
	assert.ok(main, `${file}: app-shell must include the main bundle`);
	assert.ok(styles, `${file}: app-shell must include the styles bundle`);
}

function verifyWorker({ index, dataGroups, assetGroups }, file, generated) {
	assert.equal(index, '/index.html', `${file}: service worker must use the deployed SPA index`);
	assert.ok(generated ? !dataGroups?.length : dataGroups === undefined,
		`${file}: service worker must not cache API responses`);
	verifyShell(assetGroups, file, generated);
	for (const group of assetGroups) {
		if (!generated)
			assert.equal(group.resources.urls, undefined, `${file}: cache same-origin files only`);
		const paths = generated ? [...(group.urls ?? []), ...(group.patterns ?? [])] : group.resources.files ?? [];
		for (const path of paths) {
			assert.match(path, /^\/(?![\\/])/, `${file}: service worker resource must be same-origin: ${path}`);
		}
	}
}

async function verifyProject(project, { production, development }) {
	assert.equal(production.outputHashing, 'all', `${project}: production builds must hash all output bundles`);
	const file = `${project}/ngsw-config.json`;
	for (const build of [production, development]) {
		assert.equal(build.serviceWorker, file, `${project}: deployable builds must generate the service worker manifest`);
	}
	verifyWorker(await readJson(file), file, false);
}

function hasContentHash(bundle) {
	// Earlier hyphens cannot rescue an invalid suffix after the last candidate.
	const stem = basename(bundle).replace(/\.(?:css|js)$/, '');
	const separator = stem.lastIndexOf('-', stem.length - 9);
	return separator > 0 && /^[A-Za-z0-9_-]{8,}$/.test(stem.slice(separator + 1));
}

async function verifyOutput(root, allowUnhashed) {
	const manifest = resolve(root, 'ngsw.json');
	verifyWorker(await readJson(manifest), manifest, true);
	await stat(resolve(root, 'ngsw-worker.js'));
	const index = resolve(root, 'index.html');
	const html = await readFile(index, 'utf8');
	const bundles = new Set();
	for (const [, asset] of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)) {
		if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(asset)) continue;
		const { pathname } = new URL(asset, 'https://localhost/');
		if (/\.(?:css|js)$/i.test(pathname)) bundles.add(pathname);
	}
	assert.ok(bundles.size, `${index}: no local CSS or JS bundles found`);
	for (const path of bundles) {
		await stat(resolve(root, '.' + path));
		if (!allowUnhashed)
			assert.ok(hasContentHash(path), `${index}: production bundle is not content-hashed: ${path}`);
	}
}

export async function verifyHostingCache(args) {
	const [config = 'firebase.json', ...roots] = args.filter((arg) => arg !== '--allow-unhashed');
	const { hosting } = await readJson(config);
	const targets = Array.isArray(hosting) ? hosting : [hosting];
	const { projects } = await readJson('angular.json');
	for (const [name, callables] of Object.entries(SAME_ORIGIN_CALLABLES)) {
		const target = targets.find((candidate) => candidate.target === name);
		assert.ok(target, `Missing Firebase Hosting target: ${name}`);
		verifyRoutes(target, callables);
		verifyHeaders(target);
		await verifyProject(name, projects[name].architect.build.configurations);
	}
	for (const root of roots) await verifyOutput(root, args.includes('--allow-unhashed'));
	return roots.length;
}

if (import.meta.main) {
	const count = await verifyHostingCache(process.argv.slice(2));
	console.log(`Hosting cache policy is valid for ${count} checked build output(s).`);
}
