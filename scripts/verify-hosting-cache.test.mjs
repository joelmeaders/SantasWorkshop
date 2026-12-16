import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { verifyHostingCache } from './verify-hosting-cache.mjs';

async function output(t, main = 'main-abc12345.js') {
	const root = await mkdtemp(join(tmpdir(), 'hosting-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const write = (file, data = '') => writeFile(join(root, file), data);
	const styles = 'styles-abc12345.css';
	const shell = { name: 'app-shell', urls: ['/index.html', '/' + main, '/' + styles] };
	const manifest = { index: '/index.html', assetGroups: [shell] };
	const save = () => write('ngsw.json', JSON.stringify(manifest));
	await write(main);
	await write(styles);
	await write('ngsw-worker.js');
	await write('index.html', `<script src="${main}"></script><link href="${styles}">`);
	await save();
	return { root, write, manifest, shell, save };
}

test('checks absolute and relative bundle paths against the same deployed root', async (t) => {
	const { root, write } = await output(t);
	await write('index.html', '<script src="/main-abc12345.js"></script><link href="./styles-abc12345.css?v=1">');
	await verifyHostingCache(['firebase.json', root]);
	await write('index.html', '<script src="/missing-abc12345.js?rev=23"></script><link href="styles-abc12345.css">');
	await assert.rejects(verifyHostingCache(['firebase.json', root]), /missing-abc12345/);
});

test('requires production hashes and still verifies local files on development builds', async (t) => {
	const { root, write } = await output(t, 'main.js');
	await assert.rejects(verifyHostingCache(['firebase.json', root]), /content-hashed/);
	await verifyHostingCache(['--allow-unhashed', 'firebase.json', root]);
	await write('index.html', '<script src="missing.js"></script>');
	await assert.rejects(verifyHostingCache(['firebase.json', root, '--allow-unhashed']), /missing\.js/);
});

test('rejects remote worker resources, API caching and a missing shell bundle', async (t) => {
	const { root, shell, manifest, save } = await output(t);
	const check = async (error) => {
		await save();
		await assert.rejects(verifyHostingCache(['firebase.json', root]), error);
	};
	for (const path of ['//cdn.example/x.js', '/\\cdn.example/x.js', 'https://cdn.example/x.js']) {
		shell.urls.push(path);
		await check(/same-origin/);
		shell.urls.pop();
	}
	manifest.dataGroups = [{ name: 'api' }];
	await check(/API responses/);
	manifest.dataGroups = [];
	shell.urls.pop();
	await check(/styles/);
});

test('rejects a late static cache override and a callable hidden by the SPA fallback', async (t) => {
	const { root, write } = await output(t);
	const config = JSON.parse(await readFile('firebase.json', 'utf8'));
	const { headers, rewrites } = config.hosting.find(({ target }) => target === 'santashop-admin');
	const check = async (error) => {
		await write('config.json', JSON.stringify(config));
		await assert.rejects(verifyHostingCache([join(root, 'config.json')]), error);
	};
	const asset = headers.findIndex(({ source }) => source === '**/assets/**');
	headers.push(...headers.splice(asset, 1));
	await check(/static asset/);
	headers.splice(asset, 0, headers.pop());
	rewrites.push(...rewrites.splice(rewrites.findIndex(({ source }) => source === '/requestPasswordReset'), 1));
	await check(/requestPasswordReset/);
});
