import * as fc from 'fast-check';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { configImpact } from './ci-config-impact.mjs';
import { selectChanges } from './ui-targets.mjs';

const require = createRequire(import.meta.url);
const { load, dump } = createRequire(require.resolve('eslint'))('js-yaml');
const SHARED = 'scripts/__shared-input__';
const input = (name) => `santashop-${name}/__build-input__`;
const json = JSON.stringify;
const reader = (files) => (path) =>
	files[path] === undefined ? undefined : json(files[path]);
const readRepository = (path) => {
	try {
		return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
	} catch {
		return undefined;
	}
};
const manifests = {
	'package.json': {
		devDependencies: {
			'@angular/build': 'catalog:',
			storybook: 'catalog:',
		},
	},
	'santashop-app/package.json': { dependencies: { firebase: 'catalog:' } },
	'santashop-admin/package.json': {
		dependencies: { firebase: 'catalog:', 'chart.js': 'catalog:' },
	},
	'santashop-functions/package.json': {
		dependencies: { firebase: 'catalog:functions' },
	},
};

const noWork = {
	ui: [],
	e2e: [],
	storybook: [],
	shared: false,
	functions: false,
	tooling: false,
	deploy: [],
};

const leaf = (project, after, before = {}) =>
	configImpact(
		`santashop-${project}/package.json`,
		json(before),
		json(after),
	);

// Always cover each change in isolation, then exercise combinations.
function checkCombinations(values, check) {
	fc.assert(fc.property(fc.subarray(values, { minLength: 1 }), check), {
		seed: 20261213,
		numRuns: 20,
		examples: values.map((value) => [[value]]),
	});
}

test('leaf test and lint scripts validate just their application', () => {
	const scripts = ['test', 'test:unit', 'pretest', 'lint', 'lint:check'];
	checkCombinations(scripts, (names) => {
		const manifest = (value) => ({
			scripts: Object.fromEntries(names.map((name) => [name, value])),
		});
		for (const project of ['app', 'admin']) {
			const paths = leaf(project, manifest('after'), manifest('before'));
			assert.deepEqual(selectChanges(paths), {
				...noWork,
				ui: [project],
			});
		}
	});
});

test('Functions tests and test tools never trigger deployment', () => {
	const expected = { ...noWork, functions: true };
	const scripts = { 'test:unit': 'new command' };
	assert.deepEqual(selectChanges(leaf('functions', { scripts })), expected);
	checkCombinations(['vitest', 'eslint', 'fast-check'], (names) => {
		const devDependencies = Object.fromEntries(
			names.map((name) => [
				name,
				name === 'fast-check' ? 'catalog:' : 'catalog:functions',
			]),
		);
		assert.deepEqual(
			selectChanges(leaf('functions', { devDependencies })),
			expected,
		);
	});
});

test('runtime changes select only the owning app and its consumers', () => {
	const changes = [
		{ version: '2' },
		{ name: '@santashop/renamed' },
		{ scripts: { prebuild: 'new build step' } },
		{ scripts: { 'config:prod': 'new config' } },
		{ dependencies: { firebase: 'new' } },
		{ devDependencies: { typescript: 'new' } },
	];
	checkCombinations(changes, (items) => {
		for (const project of ['app', 'admin']) {
			const targets = [project];
			const paths = leaf(project, Object.assign({}, ...items));
			assert.deepEqual(selectChanges(paths), {
				...noWork,
				ui: targets,
				e2e: targets,
				storybook: targets,
				deploy: targets,
			});
		}
	});
});

test('Functions runtime changes and E2E scripts select distinct consumers', () => {
	const backend = leaf('functions', {
		dependencies: { 'firebase-admin': 'catalog:functions' },
	});
	const journeys = leaf('e2e', { scripts: { test: 'new test runner' } });
	const expected = { ...noWork, e2e: ['app', 'admin'] };
	assert.deepEqual(selectChanges(journeys), expected);
	assert.deepEqual(selectChanges(backend), {
		...expected,
		functions: true,
		deploy: ['functions'],
	});
});
test('descriptive package metadata is inert for every project', () => {
	const metadata = fc.record(
		{ author: fc.string(), license: fc.string(), description: fc.string() },
		{ requiredKeys: [] },
	);
	fc.assert(
		fc.property(metadata, (change) => {
			for (const project of [
				'app',
				'admin',
				'functions',
				'core',
				'models',
				'e2e',
			])
				assert.deepEqual(leaf(project, change), []);
		}),
		{ seed: 20261213, numRuns: 25 },
	);
});
test('shared version changes preserve all downstream deployments', () => {
	fc.assert(
		fc.property(fc.integer({ min: 2 }), (version) => {
			for (const project of ['core', 'models']) {
				const selection = selectChanges(
					leaf(
						project,
						{ version: String(version) },
						{ version: '1' },
					),
				);
				assert.equal(selection.shared, true);
				assert.deepEqual(
					selection.deploy,
					project === 'models'
						? ['app', 'admin', 'functions']
						: ['app', 'admin'],
				);
			}
		}),
		{ seed: 20261213, numRuns: 15 },
	);
});
test('known root helpers retain runtime callers without expanding sibling E2E suites', () => {
	const before = {
		scripts: {
			'storybook:build': 'old',
			'ci:app:build': 'pnpm run storybook:build',
			'e2e:test:app': 'old',
			'e2e:test': 'pnpm run e2e:test:app && pnpm run e2e:test:admin',
		},
	};
	const after = structuredClone(before);
	after.scripts['storybook:build'] = 'new';
	assert.deepEqual(configImpact('package.json', json(before), json(after)), [
		'.storybook/__tooling__',
		input('app'),
	]);
	const e2e = structuredClone(before);
	e2e.scripts['e2e:test:app'] = 'new';
	assert.deepEqual(configImpact('package.json', json(before), json(e2e)), [
		'santashop-e2e/tests/public/__tooling__',
	]);
});

test('a changed helper reaches all runtime callers once through a cycle, without deploying sibling test suites', () => {
	const scripts = {
		'storybook:build': 'pnpm run storybook:prepare-assets',
		'storybook:prepare-assets': 'pnpm run storybook:build && node prepare.mjs',
		'ci:app:build': 'npm run storybook:prepare-assets',
		'ci:admin:build': 'pnpm storybook:build',
		'ci:admin:test': 'pnpm run storybook:build',
		'functions:test': 'pnpm run storybook:prepare-assets',
	};
	const after = { ...scripts, 'storybook:prepare-assets': 'node replacement.mjs' };
	for (const [from, to] of [[scripts, after], [after, scripts]]) {
		const changes = configImpact('package.json', json({ scripts: from }), json({ scripts: to }));
		assert.deepEqual(changes, ['.storybook/__tooling__', input('admin'), input('app')]);
		assert.deepEqual(selectChanges(changes).deploy, ['app', 'admin']);
	}
});

test('root test scripts stay validation-only when a build invokes them', () => {
	const before = {
		scripts: {
			'ci:app:test': 'old',
			'ci:app:build': 'pnpm run ci:app:test && ng build santashop-app',
		},
	};
	const after = structuredClone(before);
	after.scripts['ci:app:test'] = 'new';
	assert.deepEqual(
		selectChanges(configImpact('package.json', json(before), json(after))),
		{ ...noWork, ui: ['app'] },
	);
});

test('unhandled paths use the path selector; missing or malformed config fails closed', () => {
	assert.equal(configImpact('README.md', '', ''), null);
	assert.deepEqual(configImpact('package.json', '', '{}'), [SHARED]);
	assert.deepEqual(configImpact('package.json', '{}', '{invalid'), [SHARED]);
	assert.deepEqual(configImpact('pnpm-lock.yaml', '[]', '{}'), [SHARED]);
});

test('formatting, object key order and root release metadata do not select deployments', () => {
	assert.deepEqual(
		configImpact(
			'package.json',
			'{"version":"1","scripts":{"app:build":"build"}}',
			'{ "scripts": { "app:build": "build" }, "version": "2" }',
		),
		[],
	);
});

for (const [script, expected] of [
	['ci:app:build:test', input('app')],
	['config:admin:prod', input('admin')],
	['functions:test:unit', 'santashop-functions/__config__.spec.ts'],
	['ci:app:test', 'santashop-app/__config__.spec.ts'],
	['storybook:visual', '.storybook/__tooling__'],
	['e2e:test:app', 'santashop-e2e/tests/public/__tooling__'],
	['e2e:test:admin', 'santashop-e2e/tests/admin/__tooling__'],
	['e2e:functions:ready', 'firebase.e2e.json'],
	['some-new-task', SHARED],
]) {
	test(`root script ${script} selects its consumer`, () => {
		assert.deepEqual(
			configImpact(
				'package.json',
				json({ scripts: { [script]: 'old' } }),
				json({ scripts: { [script]: 'new' } }),
			),
			[expected],
		);
	});
}

test('root dependencies select the union of their package consumers', () => {
	const read = reader(manifests);
	const packages = [
		['dependencies', 'chart.js', ['admin']],
		['dependencies', 'firebase', ['admin', 'app']],
		['devDependencies', '@angular/build', ['core']],
	];
	checkCombinations(packages, (changes) => {
		const after = {};
		const expected = new Set();
		for (const [kind, name, consumers] of changes) {
			(after[kind] ??= {})[name] = 'catalog:';
			for (const consumer of consumers) expected.add(input(consumer));
		}
		const paths = configImpact(
			'package.json',
			'{}',
			json(after),
			read,
			read,
		);
		assert.deepEqual(paths.sort(), [...expected].sort());
	});
});

test('unknown installation settings affect all consumers', () => {
	assert.deepEqual(
		configImpact('package.json', '{}', json({ engines: { node: '>=26' } })),
		[SHARED],
	);
	assert.deepEqual(
		configImpact(
			'pnpm-workspace.yaml',
			'packages: []',
			'packages: [new-package]',
		),
		[SHARED],
	);
});

test('global Angular options select all UI consumers', () => {
	assert.deepEqual(
		configImpact('angular.json', '{}', json({ cli: { analytics: false } })),
		[input('core')],
	);
});
test('Angular target changes stay scoped to their project and task', () => {
	for (const project of ['admin', 'app']) {
		const name = 'santashop-' + project;
		const targets = {
			build: input(project),
			test: name + '/__config__.spec.ts',
			storybook: '.storybook/__tooling__',
		};
		const config = (architect) =>
			json({ projects: { [name]: { architect } } });
		const before = {
			build: { options: { outputPath: 'old' } },
			test: { options: {} },
			storybook: {},
		};
		checkCombinations(Object.keys(targets), (changes) => {
			const after = { ...before };
			for (const target of changes)
				after[target] = { options: { changed: true } };
			const paths = configImpact(
				'angular.json',
				config(before),
				config(after),
			);
			assert.deepEqual(
				paths.sort(),
				changes.map((key) => targets[key]).sort(),
			);
		});
	}
});

const firebase = (before, after) =>
	configImpact('firebase.json', json(before), json(after));
test('Firebase hosting changes select only affected targets', () => {
	const apps = ['app', 'admin'];
	const hosting = apps.map((app) => ({
		target: 'santashop-' + app,
		headers: [],
	}));
	const before = { hosting, functions: { runtime: 'nodejs24' } };
	checkCombinations(apps, (changed) => {
		const after = structuredClone(before);
		for (const app of changed)
			after.hosting[apps.indexOf(app)].headers.push({ source: '**' });
		assert.deepEqual(
			firebase(before, after).sort(),
			changed.map(input).sort(),
		);
	});
	assert.deepEqual(
		firebase(before, { ...before, functions: { runtime: 'nodejs26' } }),
		[input('functions')],
	);
	assert.deepEqual(
		firebase(before, { ...before, emulators: { auth: { port: 9099 } } }),
		['firebase.e2e.json'],
	);
});

test('Firebase removed targets and changed rules paths retain their consumer', () => {
	for (const app of ['app', 'admin']) {
		const hosting = [{ target: 'santashop-' + app }];
		assert.deepEqual(firebase({ hosting }, {}), [input(app)]);
	}
	const rules = (path) => ({ firestore: { rules: path } });
	assert.deepEqual(firebase(rules('firestore.rules'), rules('new.rules')), [
		'firestore.rules',
		'new.rules',
	]);
	assert.deepEqual(firebase({}, { hosting: { public: 'dist/unknown' } }), [
		SHARED,
	]);
});

const lockPath = 'pnpm-lock.yaml';
const workspacePath = 'pnpm-workspace.yaml';
const yamlImpact = (file, before, after, read) =>
	configImpact(file, dump(before), dump(after), read, read);

test('workspace and lockfile catalogs select just the consumers of changed packages', () => {
	const entries = [
		['default', 'firebase', ['app', 'admin']],
		['default', 'chart.js', ['admin']],
		['functions', 'firebase', ['functions']],
	];
	const read = reader(manifests);
	checkCombinations(entries, (changes) => {
		const before = {
			default: { firebase: '1', 'chart.js': '1' },
			functions: { firebase: '1' },
		};
		const after = structuredClone(before);
		for (const [catalog, name] of changes) after[catalog][name] = '2';
		const expected = [
			...new Set(
				changes.flatMap(([, , consumers]) => consumers.map(input)),
			),
		].sort();
		const workspace = ({ default: catalog, functions }) => ({
			catalog,
			catalogs: { functions },
		});
		const lock = (catalogs) => ({ ...lockFixture(), catalogs });
		assert.deepEqual(
			yamlImpact(
				workspacePath,
				workspace(before),
				workspace(after),
				read,
			),
			expected,
		);
		assert.deepEqual(
			yamlImpact(lockPath, lock(before), lock(after), read),
			expected,
		);
	});
});

test('catalog changes without manifests conservatively select the owning projects', () => {
	const change = (name) =>
		yamlImpact(
			workspacePath,
			{},
			{ catalogs: { [name]: { firebase: '1' } } },
		);
	assert.deepEqual(change('default'), [SHARED]);
	assert.deepEqual(change('functions'), [input('functions')]);
});
function lockFixture() {
	const dependency = (name, version = '1.0.0') => ({
		dependencies: { [name]: { specifier: '^1', version } },
	});
	const build = { specifier: 'catalog:', version: '1.0.0' };
	return {
		lockfileVersion: '9.0',
		settings: { autoInstallPeers: false },
		importers: {
			'.': { devDependencies: { '@angular/build': build } },
			'santashop-app': dependency('frontend', '1.0.0(peer@1)'),
			'santashop-admin': dependency('frontend', '1.0.0(peer@1)'),
			'santashop-functions': dependency('backend'),
		},
		packages: {
			'@angular/build@1.0.0': { resolution: { integrity: 'angular' } },
			'frontend@1.0.0': { resolution: { integrity: 'frontend' } },
			'backend@1.0.0': { resolution: { integrity: 'backend' } },
			'child@1.0.0': { resolution: { integrity: 'child' } },
			'child@2.0.0': { resolution: { integrity: 'child2' } },
		},
		snapshots: {
			'@angular/build@1.0.0': {},
			'frontend@1.0.0(peer@1)': {},
			'backend@1.0.0': { dependencies: { child: '1.0.0' } },
			'child@1.0.0': {},
			'child@2.0.0': {},
		},
	};
}

test('integrity changes reach every affected importer, with test tools kept validation-only', () => {
	const before = lockFixture();
	before.importers['santashop-functions'].devDependencies = {
		vitest: { version: '1.0.0' },
	};
	before.snapshots['vitest@1.0.0'] = {};
	before.packages['vitest@1.0.0'] = { resolution: { integrity: 'vitest' } };
	const packages = [
		['frontend', [input('admin'), input('app')]],
		['@angular/build', [input('core')]],
		['vitest', ['santashop-functions/__config__.spec.ts']],
		['child', [input('functions')]],
	];
	checkCombinations(packages, (changes) => {
		const after = structuredClone(before);
		for (const [name] of changes)
			after.packages[name + '@1.0.0'].resolution.integrity += '-changed';
		assert.deepEqual(
			yamlImpact(lockPath, before, after),
			changes.flatMap(([, paths]) => paths).sort(),
		);
	});
});

test('root dev-only fast-check changes validate properties without deploy selection', () => {
	const dependency = 'fast-check';
	const manifest = { devDependencies: { [dependency]: 'catalog:' } };
	const before = lockFixture();
	const after = structuredClone(before);
	after.importers['.'].devDependencies[dependency] = {
		specifier: 'catalog:',
		version: '1.0.0',
	};
	after.packages['fast-check@1.0.0'] = {
		resolution: { integrity: 'fast-check' },
	};
	after.snapshots['fast-check@1.0.0'] = {};
	const read = reader({ 'package.json': manifest });

	for (const paths of [
		configImpact('package.json', '{}', json(manifest), read, read),
		yamlImpact(
			workspacePath,
			{},
			{ catalog: { [dependency]: '1.0.0' } },
			read,
		),
		yamlImpact(lockPath, before, after, read),
	]) {
		const selection = selectChanges(paths);
		assert.deepEqual(selection.ui, ['app', 'admin']);
		assert.equal(selection.functions, true);
		assert.deepEqual(selection.deploy, []);
	}

	const runtime = configImpact(
		'package.json',
		'{}',
		json({ dependencies: { [dependency]: 'catalog:' } }),
	);
	assert.deepEqual(selectChanges(runtime).deploy, [
		'app',
		'admin',
		'functions',
	]);
});

test('workspace links and cyclic dependency edges terminate and preserve impact', () => {
	const before = lockFixture();
	before.importers['santashop-app'].dependencies = {
		backend: { version: 'link:../santashop-functions' },
	};
	before.snapshots['child@1.0.0'].dependencies = { backend: '1.0.0' };
	const after = structuredClone(before);
	after.packages['child@1.0.0'].resolution.integrity = 'changed';
	assert.deepEqual(yamlImpact(lockPath, before, after), [
		input('app'),
		input('functions'),
	]);
});

test('missing snapshots, unknown lock versions and global settings fail closed', () => {
	const before = lockFixture();
	checkCombinations(['snapshot', 'version', 'setting'], (changes) => {
		const after = structuredClone(before);
		if (changes.includes('snapshot')) delete after.snapshots['child@1.0.0'];
		if (changes.includes('version')) after.lockfileVersion = '10.0';
		if (changes.includes('setting')) after.settings.autoInstallPeers = true;
		assert.ok(yamlImpact(lockPath, before, after).includes(SHARED));
	});
});

test('backend transitive changes stay scoped to Functions in both root overrides and the lockfile', () => {
	const before = lockFixture();
	const after = structuredClone(before);
	after.snapshots['backend@1.0.0'].dependencies.child = '2.0.0';
	after.overrides = { child: '2.0.0' };
	const expected = [input('functions')];
	const root = (child) => json({ pnpm: { overrides: { child } } });
	const read = (lock) => (path) =>
		path === lockPath ? dump(lock) : undefined;
	assert.deepEqual(yamlImpact(lockPath, before, after), expected);
	assert.deepEqual(
		configImpact(
			'package.json',
			root('1.0.0'),
			root('2.0.0'),
			read(before),
			read(after),
		),
		expected,
	);
});

test('the repository lockfile supports no-op, Functions, and frontend integrity changes', () => {
	const beforeText = readRepository('pnpm-lock.yaml');
	const before = load(beforeText);
	assert.deepEqual(
		configImpact(
			'pnpm-lock.yaml',
			beforeText,
			beforeText,
			readRepository,
			readRepository,
		),
		[],
	);
	for (const [name, expected] of [
		['@aws-sdk/client-ses@', [input('functions')]],
		['@codemirror/view@', [input('admin')]],
	]) {
		const after = structuredClone(before);
		const packageKey = Object.keys(after.packages).find((key) =>
			key.startsWith(name),
		);
		assert.ok(packageKey, `Expected actual package ${name}`);
		after.packages[packageKey].resolution.integrity += '-changed';
		assert.deepEqual(
			configImpact(
				'pnpm-lock.yaml',
				beforeText,
				dump(after),
				readRepository,
				readRepository,
			),
			expected,
		);
	}
});
