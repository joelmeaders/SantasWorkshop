import * as fc from 'fast-check';
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectChanges } from './ui-targets.mjs';

const empty = {
	ui: [],
	e2e: [],
	storybook: [],
	shared: false,
	functions: false,
	tooling: false,
	deploy: [],
};
const application = (target) => ({
	...empty,
	ui: [target],
	e2e: [target],
	storybook: [target],
	deploy: [target],
});
const admin = application('admin');

for (const target of ['app', 'admin']) {
	test(
		target +
			' changes stay scoped with duplicate paths, docs and matching E2E changes',
		() => {
			const main = `santashop-${target}/src/main.ts`;
			const readme = `santashop-${target}/README.md`;
			const e2e =
				target === 'app'
					? 'santashop-e2e/tests/public/signup.spec.ts'
					: 'santashop-e2e/tests/admin/checkin.spec.ts';
			const extras = fc.array(
				fc.constantFrom(main, readme, e2e, 'CHANGELOG.md'),
			);
			fc.assert(
				fc.property(extras, (paths) => {
					assert.deepEqual(
						selectChanges([main, ...paths]),
						application(target),
					);
				}),
				{
					seed: 20261213,
					examples: [[[]], [[readme, 'CHANGELOG.md']], [[e2e]]],
				},
			);
		},
	);
}

for (const proof of [
	'santashop-models/src/lib/waiting-list-policy.proof.lean',
	'santashop-functions/src/fn/waitingListDelivery.def.lean',
	'santashop-models/lakefile.lean',
	'santashop-functions/lean-toolchain',
	'santashop-functions/src/fn/YearlyReset.model/YearlyReset.tla',
	'santashop-functions/src/fn/YearlyReset.model/MCYearlyReset.cfg',
	'santashop-functions/src/fn/RegistrationEmail.model/crosscheck/replay.mjs',
	'scripts/verify-functions-proofs.mjs',
]) {
	test(proof + ' selects Functions checks without deployment', () => {
		assert.deepEqual(selectChanges([proof]), { ...empty, functions: true });
	});
}

for (const [name, paths, expected] of [
	[
		'root tooling tests are selected without publishing application code',
		['scripts/verify-admin-hosted-callables.test.mjs'],
		{ ...empty, tooling: true },
	],
	[
		'new root tooling tests are selected automatically',
		['scripts/new-tool.test.mjs'],
		{ ...empty, tooling: true },
	],
	[
		'hosted callable verifier selects its regression tests',
		['scripts/verify-admin-hosted-callables.mjs'],
		{
			...empty,
			ui: ['admin'],
			e2e: ['admin'],
			storybook: ['admin'],
			tooling: true,
		},
	],
	[
		'email template assets select their content checks',
		[
			'santashop-admin/src/assets/email-templates/2026/registration-confirmation-2026-en.json',
		],
		{ ...admin, tooling: true },
	],
	[
		'email template starter scripts are tooling only',
		[
			'scripts/generate-2026-email-templates.mjs',
			'scripts/email-template-starters.test.mjs',
		],
		{ ...empty, tooling: true },
	],
	[
		'email template starter scripts and assets deploy only Admin Hosting',
		[
			'scripts/generate-2026-email-templates.mjs',
			'scripts/email-template-starters.test.mjs',
			'santashop-admin/src/assets/email-templates/2026/registration-confirmation-2026-en.json',
		],
		{ ...admin, tooling: true },
	],
	[
		'app E2E only',
		['santashop-e2e/tests/public/signup.spec.ts'],
		{ ...empty, e2e: ['app'] },
	],
	[
		'admin E2E only',
		['santashop-e2e/tests/admin/checkin.spec.ts'],
		{ ...empty, e2e: ['admin'] },
	],
	[
		'shared E2E fixtures',
		['santashop-e2e/fixtures/account.ts'],
		{ ...empty, e2e: ['app', 'admin'] },
	],
	[
		'app unit only',
		['santashop-app/src/main.spec.ts'],
		{ ...empty, ui: ['app'] },
	],
	[
		'app story only',
		['santashop-app/src/main.stories.ts'],
		{ ...empty, storybook: ['app'] },
	],
	[
		'admin snapshot only',
		['storybook-visual/snapshots/windows-2022/mobile/admin-checkin.png'],
		{ ...empty, storybook: ['admin'] },
	],
	[
		'app snapshot only',
		[
			'storybook-visual/snapshots/windows-2022/mobile/registration-home.png',
		],
		{ ...empty, storybook: ['app'] },
	],
	[
		'shared core',
		['santashop-core/src/index.ts'],
		{
			...empty,
			ui: ['app', 'admin'],
			e2e: ['app', 'admin'],
			storybook: ['app', 'admin'],
			shared: true,
			deploy: ['app', 'admin'],
		},
	],
	[
		'backend runtime',
		['santashop-functions/src/index.ts'],
		{
			...empty,
			e2e: ['app', 'admin'],
			functions: true,
			deploy: ['functions'],
		},
	],
	[
		'backend tests',
		['santashop-functions/test/unit/signup.test.ts'],
		{ ...empty, functions: true },
	],
	[
		'backend test config',
		['santashop-functions/__config__.spec.ts'],
		{ ...empty, functions: true },
	],
	[
		'rules',
		['firestore.rules'],
		{ ...empty, e2e: ['app', 'admin'], functions: true, deploy: ['rules'] },
	],
	[
		'CI workflow',
		['.github/workflows/release-gate.yml'],
		{ ...empty, tooling: true },
	],
	['CI selector', ['scripts/ci-changes.mjs'], { ...empty, tooling: true }],
	[
		'maintained documentation and diagrams only',
		[
			'README.md',
			'docs/release-readiness.md',
			'docs/app/diagrams/data-and-function-flow.mmd',
			'santashop-functions/README.md',
		],
		empty,
	],
	['empty diff', [], empty],
])
	test(name, () => assert.deepEqual(selectChanges(paths), expected));

test('shared models validate and publish all consumers', () => {
	const actual = selectChanges(['santashop-models/src/index.ts']);
	assert.deepEqual(actual.deploy, ['app', 'admin', 'functions']);
	assert.equal(actual.functions, true);
	assert.equal(actual.shared, true);
});
test('unknown executable inputs remain conservative', () =>
	assert.deepEqual(selectChanges(['unknown.mjs']).deploy, [
		'app',
		'admin',
		'functions',
	]));

for (const [path, expected] of [
	[
		'.github/workflows/storybook-pr-validation.yml',
		{ storybook: ['app', 'admin'] },
	],
	['.github/workflows/e2e-target.yml', { e2e: ['app', 'admin'] }],
	[
		'.github/workflows/functions-pr-validation.yml',
		{ functions: true, e2e: ['app', 'admin'] },
	],
	[
		'.github/workflows/admin-test-and-prod-release.yml',
		{ ui: ['admin'], e2e: ['admin'], storybook: ['admin'] },
	],
])
	test('workflow validates its consumer without deployment: ' + path, () =>
		assert.deepEqual(selectChanges([path]), {
			...empty,
			tooling: true,
			...expected,
		}),
	);

for (const [path, deploy] of [
	['scripts/remote-config-deploy.cjs', ['functions', 'rules']],
	['scripts/remote-config-gateway.cjs', ['functions']],
	['scripts/remote-config-readiness.cjs', ['functions']],
])
	test('deployment script selects every owned target: ' + path, () =>
		assert.deepEqual(selectChanges([path]), {
			...empty,
			e2e: ['app', 'admin'],
			functions: true,
			deploy,
		}),
	);

test('CLI deployment recovery retains all validations and includes rules/indexes', () => {
	assert.deepEqual(
		selectChanges([
			'scripts/firebase-deploy-cli.cjs',
			'scripts/remote-config-deploy.cjs',
			'scripts/ui-targets.mjs',
			'scripts/ui-targets.test.mjs',
			'santashop-functions/test/unit/utility/firebase-deploy-cli.spec.ts',
		]),
		{
			ui: ['app', 'admin'],
			e2e: ['app', 'admin'],
			storybook: ['app', 'admin'],
			shared: true,
			functions: true,
			tooling: true,
			deploy: ['app', 'admin', 'functions', 'rules'],
		},
	);
});

test('combining changes can never drop a required check or deployment target', () => {
	const paths = [
		'santashop-core/src/index.ts', 'santashop-admin/src/admin.page.stories.ts',
		'santashop-functions/src/index.ts', 'santashop-app/src/index.html',
		'vitest.admin.config.mjs', '.github/workflows/release-gate.yml',
		'santashop-e2e/tests/admin/smoke.spec.ts', 'storage.rules', 'CHANGELOG.md',
	];
	fc.assert(fc.property(fc.array(fc.constantFrom(...paths)), (changes) => {
		const result = selectChanges(changes);
		assert.deepEqual(result, selectChanges([...changes].reverse()));
		for (const path of changes) {
			const required = selectChanges([path]);
			for (const key of ['shared', 'functions', 'tooling']) {
				if (required[key]) assert.ok(result[key], path + ' requires ' + key);
			}
			for (const key of ['ui', 'e2e', 'storybook', 'deploy']) {
				for (const name of required[key]) assert.ok(result[key].includes(name), path + ' requires ' + name);
			}
		}
	}), { seed: 20261214, examples: [[[paths[0], paths[4]]]] });
});

test('shared load settings also build the Functions isolation probe', () => {
	assert.deepEqual(selectChanges(['scripts/load/network.json']), {
		...empty, functions: true, tooling: true, e2e: ['app', 'admin'], deploy: ['functions'],
	});
});

test('browser bundle verification checks both clients without publishing a backend', () => {
	const both = ['app', 'admin'];
	assert.deepEqual(selectChanges(['scripts/verify-browser-bundle.mjs']), {
		...empty, ui: both, storybook: both, e2e: both,
	});
});

test('the hosting verifier selects its contract tests and both UI checks', () => {
	const both = ['app', 'admin'];
	assert.deepEqual(selectChanges(['scripts/verify-hosting-cache.mjs']), {
		...empty, ui: both, storybook: both, e2e: both, tooling: true,
	});
});

test('the Git helper used by CI and load tooling does not publish a site', () => {
	assert.deepEqual(selectChanges(['scripts/git.mjs']), { ...empty, tooling: true });
});
