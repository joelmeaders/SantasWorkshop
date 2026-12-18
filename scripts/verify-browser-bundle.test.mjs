import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const lite = 'node_modules/@firebase/firestore/dist/lite/index.browser.esm.js';
const full = 'node_modules/@firebase/firestore/dist/index.browser.esm.js';

for (const app of ['app', 'admin']) {
	test(`${app} accepts deferred Lite and rejects both eager Lite and full Firestore in lazy chunks`, t => {
		const file = join(tmpdir(), `browser-stats-${randomUUID()}.json`);
		t.after(() => rmSync(file, { force: true }));
		function verify(kind, modules) {
			const outputs = {
				'main.js': {
					entryPoint: `santashop-${app}/src/main.ts`, bytes: 100,
					imports: [{ path: 'route.js', kind }],
				},
				'route.js': {
					bytes: 100, imports: [{ path: 'firestore.js', kind: 'import-statement' }],
				},
				'firestore.js': { bytes: 100, inputs: Object.fromEntries(modules.map(path => [path, {}])) },
			};
			writeFileSync(file, JSON.stringify({ outputs }));
			return spawnSync(process.execPath, [join(import.meta.dirname, 'verify-browser-bundle.mjs'), app, file], {
				encoding: 'utf8',
			});
		}

		const deferred = verify('dynamic-import', [lite]);
		assert.equal(deferred.status, 0, deferred.stderr);
		const eager = verify('import-statement', [lite]);
		assert.notEqual(eager.status, 0);
		assert.match(eager.stderr, /initial graph contains deferred dependencies/);
		const mixed = verify('dynamic-import', [lite, full]);
		assert.notEqual(mixed.status, 0);
		assert.match(mixed.stderr, /Full Firestore detected/);
	});
}
