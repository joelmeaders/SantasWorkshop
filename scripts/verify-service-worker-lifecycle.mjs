import assert from 'node:assert/strict';
import { open, readFile } from 'node:fs/promises';
import http from 'node:http';
import { once } from 'node:events';
import { basename, extname, join, resolve, sep } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { chromium } from '@playwright/test';

const probes = new Map([
	['/api/sw-lifecycle-probe', { type: 'text/plain', body: 'api probe' }],
	['/qr/sw-lifecycle-probe.png', { type: 'image/png', body: 'not-a-real-qr' }],
]);
const types = new Map([
	['.html', 'text/html; charset=utf-8'],
	['.js', 'text/javascript; charset=utf-8'],
	['.css', 'text/css; charset=utf-8'],
	['.json', 'application/json; charset=utf-8'],
]);

async function build(directory) {
	const root = resolve(import.meta.dirname, '..', directory);
	const { hashTable } = JSON.parse(await readFile(join(root, 'ngsw.json'), 'utf8'));
	assert.ok(hashTable, `${root} does not contain an Angular service-worker hash table`);
	return { root, hashTable };
}

async function serveAsset(request, response, root, pathname) {
	const file = resolve(root, pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1)));
	if (!file.startsWith(root + sep)) {
		response.writeHead(400).end('Invalid path');
		return;
	}

	const navigation = request.method === 'GET' && !extname(pathname) && request.headers.accept?.includes('text/html');
	const asset = await open(file).catch(() => null);
	if (!asset && !navigation) {
		response.writeHead(404).end('Not found');
		return;
	}
	const source = asset ?? await open(join(root, 'index.html'));
	const name = asset ? basename(file) : 'index.html';
	const metadata = name === 'ngsw.json' || name === 'ngsw-worker.js';
	response.writeHead(200, {
		'Cache-Control': metadata ? 'no-cache, no-store, must-revalidate' : 'public, max-age=31536000, immutable',
		'Content-Type': types.get(extname(name)) ?? 'application/octet-stream',
	});
	source.createReadStream().on('error', () => response.destroy()).pipe(response);
}

async function createServer(initial) {
	let active = initial;
	const received = new Set();
	const server = http.createServer((request, response) => {
		const { pathname } = new URL(request.url, 'http://localhost');
		const probe = probes.get(pathname);
		if (probe) {
			received.add(pathname);
			response.writeHead(200, {
				'Cache-Control': 'no-store',
				'Content-Type': probe.type,
				'X-SW-Lifecycle-Source': active === initial ? 'one' : 'two',
			}).end(probe.body);
			return;
		}
		serveAsset(request, response, active.root, pathname).catch(() => response.writeHead(500).end('Cannot serve asset'));
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	return {
		origin: `http://127.0.0.1:${server.address().port}`,
		switchTo(next) {
			received.clear();
			active = next;
		},
		received,
		close: promisify(server.close.bind(server)),
	};
}

async function checkProbes(server, page, version) {
	const paths = [...probes.keys()];
	const responses = await page.evaluate((urls) => Promise.all(urls.map(async (url) => {
		const response = await fetch(url);
		return { status: response.status, version: response.headers.get('X-SW-Lifecycle-Source') };
	})), paths);
	assert.deepEqual(responses, paths.map(() => ({ status: 200, version })));
	assert.deepEqual(server.received, new Set(paths), `Missing network probe for version ${version}`);
}

async function checkCaches(page) {
	const cached = await page.evaluate(async () => {
		const entries = [];
		for (const name of await caches.keys()) {
			const cache = await caches.open(name);
			for (const request of await cache.keys()) entries.push(new URL(request.url).pathname);
		}
		return entries;
	});
	assert.deepEqual(cached.filter((path) => /^\/(?:api|qr)(?:\/|$)/i.test(path)), [], 'API or QR response cached');
}

async function mainBundle(page, version) {
	const src = await page.locator('script[src*="main-"]').getAttribute('src');
	assert.ok(src && version.hashTable[new URL(src, page.url()).pathname], 'Expected a main bundle from this build');
	return src;
}

async function openClient(browser, origin, application, initial) {
	const admin = application === 'admin';
	const context = await browser.newContext({ serviceWorkers: 'allow' });
	await context.route('**/*', (route) =>
		new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
	);
	const page = await context.newPage();
	const email = page.locator(admin ? '#adminSignInEmail input' : '#signInEmail input');
	const password = page.locator(admin ? '#adminSignInPassword input' : '#signInPassword input');
	await page.goto(origin + (admin ? '/' : '/?mode=sign-in'), { waitUntil: 'domcontentloaded' });
	await email.waitFor();
	// Wait for this tab to be claimed before navigating. A registration alone can leave it uncontrolled.
	await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
	const navigation = await page.reload({ waitUntil: 'domcontentloaded' });
	assert.ok(navigation?.fromServiceWorker(), 'Expected Angular to assign this tab a version on navigation');
	await email.waitFor();
	return { page, email, password, main: await mainBundle(page, initial) };
}

async function waitForUpdate({ page }) {
	await page.evaluate(async () => {
		const worker = navigator.serviceWorker;
		const nonce = crypto.getRandomValues(new Uint32Array(1))[0];
		await new Promise((resolve, reject) => {
			const timeout = setTimeout(() => reject(new Error('Timed out checking for updates')), 30_000);
			const onMessage = ({ data }) => {
				if (data?.type !== 'OPERATION_COMPLETED' || data.nonce !== nonce) return;
				clearTimeout(timeout);
				worker.removeEventListener('message', onMessage);
				if (data.error) reject(new Error(data.error));
				else resolve(data.result);
			};
			worker.addEventListener('message', onMessage);
			worker.controller.postMessage({ action: 'CHECK_FOR_UPDATES', nonce });
		});
	});
	await page.locator('.app-update-prompt').filter({ hasText: 'A fresh update is ready' }).waitFor();
}

async function verifyReload({ page, email, main }, next, reload) {
	await Promise.all([page.waitForEvent('domcontentloaded'), reload()]);
	await email.waitFor();
	assert.notEqual(await mainBundle(page, next), main, 'Refresh did not load the ready version');
	await checkCaches(page);
}

async function verify(application, initial, next) {
	assert.notDeepEqual(initial.hashTable, next.hashTable, 'The two builds have identical service-worker assets');
	const server = await createServer(initial);
	let browser;
	try {
		browser = await chromium.launch({ headless: true });
		const [later, reload] = await Promise.all([
			openClient(browser, server.origin, application, initial),
			openClient(browser, server.origin, application, initial),
		]);
		const email = 'state-preservation@example.test';
		const password = crypto.randomUUID().slice(0, 15);
		await later.email.fill(email);
		await later.password.fill(password);
		await checkProbes(server, later.page, 'one');
		await checkCaches(later.page);

		server.switchTo(next);
		await Promise.all([later, reload].map(waitForUpdate));
		await later.page.getByRole('button', { name: 'Not now', exact: true }).click();
		assert.equal(await later.email.inputValue(), email);
		assert.equal(await later.password.inputValue(), password);

		await verifyReload(later, next, () => later.page.reload({ waitUntil: 'domcontentloaded' }));
		await verifyReload(reload, next, () => reload.page.getByRole('button', { name: 'Refresh page', exact: true }).click());
		await checkProbes(server, later.page, 'two');
		await checkCaches(later.page);
		console.log(`${application} service-worker lifecycle passed: registration, VERSION_READY, Later state preservation, manual refresh, explicit Reload, and no API/QR caching.`);
	} finally {
		await Promise.all([browser?.close(), server.close()]);
	}
}

const { values } = parseArgs({
	options: {
		app: { type: 'string', default: 'customer' },
		'version-one': { type: 'string' },
		'version-two': { type: 'string' },
	},
});
assert.ok(['customer', 'admin'].includes(values.app), '--app must be customer or admin');
for (const name of ['version-one', 'version-two']) {
	assert.ok(values[name], `Missing required argument: --${name}=...`);
}
await verify(values.app, await build(values['version-one']), await build(values['version-two']));
