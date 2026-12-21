import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const targets = ['app', 'admin'];
const clients = (names = targets) => ({ ui: names, e2e: names, storybook: names });
const backend = { functions: true, e2e: targets };
const functionsBuild = { ...backend, deploy: ['functions'] };
const sharedBuild = { ...clients(), functions: true, deploy: [...targets, 'functions'] };
const tooling = { tooling: true };

export const isDocumentationPath = (path) =>
	/(?:^|\/)(?:AGENTS|README|CHANGELOG)\.md$/.test(path) ||
	(path.startsWith('docs/') && /\.m?md$/.test(path));

// Workflows check their consumers without publishing the application.
const workflows = new Map([
	['storybook-pr-validation.yml', { storybook: targets }],
	['e2e-target.yml', { e2e: targets }],
	['functions-pr-validation.yml', backend],
	['functions-test-and-prod-release.yml', backend],
	['app-test-and-prod-release.yml', clients(['app'])],
	['admin-test-and-prod-release.yml', clients(['admin'])],
	['ui-target.yml', clients()],
	['app-pr-validation.yml', { ...clients(), functions: true, shared: true }],
]);

function packageChecks(path, name) {
	if ((name === 'models' || name === 'functions') && /(?:\.lean|\/lean-toolchain)$/.test(path))
		return { functions: true };
	if (name === 'functions' && /\.model\/[^/]+\.(?:tla|cfg)$/.test(path))
		return { functions: true };
	if (name === 'app' || name === 'admin') {
		const templates = path.startsWith('santashop-admin/src/assets/email-templates/');
		if (/\.stories\.[^/]+$/.test(path)) return { storybook: [name], tooling: templates };
		if (/\.spec\.[^/]+$|vitest|tsconfig\.spec/.test(path)) return { ui: [name], tooling: templates };
		return { ...clients([name]), deploy: [name], tooling: templates };
	}
	if (name === 'core' || name === 'models') {
		const runtime = !/\.spec\.|tsconfig\.spec|vitest/.test(path);
		const build = name === 'models' ? sharedBuild : { ...clients(), deploy: targets };
		return { ...build, shared: true, deploy: runtime ? build.deploy : [] };
	}
	if (name === 'functions') {
		return /\/test\/|\.spec\.|vitest|eslint|\/scripts\//.test(path) ? { functions: true } : functionsBuild;
	}
	if (path.startsWith('santashop-e2e/tests/public/')) return { e2e: ['app'] };
	if (path.startsWith('santashop-e2e/tests/admin/')) return { e2e: ['admin'] };
	return { e2e: targets };
}

function scriptChecks(path) {
	if (/^scripts\/(?:ci-|ui-targets|release-|github-secrets)/.test(path) || /^scripts\/[^/]+\.test\.mjs$/.test(path) ||
		path === 'scripts/generate-2026-email-templates.mjs' || path === 'scripts/git.mjs') return tooling;
	if (path.startsWith('scripts/verify-admin-'))
		return { ...clients(['admin']), tooling: path === 'scripts/verify-admin-hosted-callables.mjs' };
	if (path === 'scripts/verify-browser-bundle.mjs') return clients();
	if (/^scripts\/verify-(hosting|service-worker)/.test(path))
		return { ...clients(), tooling: path === 'scripts/verify-hosting-cache.mjs' };
	if (/^scripts\/(?:verify-functions|owner-export-readiness|verify-public-parameters|email-sending)/.test(path))
		return { functions: true };

	if (path === 'scripts/load/network.json') return { ...functionsBuild, tooling: true };
	if (path === 'scripts/load/configuration.cjs' || path.startsWith('scripts/load/functions/')) return functionsBuild;
	if (path.startsWith('scripts/load/')) return tooling;
	if (/^scripts\/(?:assert-functions-deploy|prepare-functions-deploy)/.test(path)) return functionsBuild;
	// The deploy entrypoint owns both Functions and rules/indexes.
	if (path === 'scripts/remote-config-deploy.cjs') return { ...backend, deploy: ['functions', 'rules'] };
	if (/^scripts\/remote-config-(deploy|gateway|readiness)/.test(path)) return functionsBuild;
	if (/^scripts\/(?:remote-config|public-parameters)/.test(path)) return sharedBuild;
	return undefined;
}

function checksFor(path) {
	if (isDocumentationPath(path)) return {};
	const project = /^santashop-(app|admin|core|models|functions|e2e)\//.exec(path)?.[1];
	if (project) return packageChecks(path, project);
	if (/^(?:\.storybook\/|storybook-visual\/|tsconfig\.storybook|vitest\.storybook|scripts\/storybook-)/.test(path)) {
		const storybook = path.includes('/registration-') ? ['app'] : path.includes('/admin-') ? ['admin'] : targets;
		return { storybook, tooling: path.startsWith('scripts/storybook-') };
	}
	if (path === 'vitest.admin.config.mjs') return clients(['admin']);
	if (/^(?:test-helpers\/|eslint\.config|vitest\.)/.test(path))
		return { ...clients(), shared: true, functions: path === 'eslint.config.js' };
	if (['firestore.rules', 'firestore.indexes.json', 'storage.rules'].includes(path))
		return { ...backend, deploy: ['rules'] };
	if (path === 'firebase.e2e.json') return { e2e: targets };
	if (path.startsWith('.github/workflows/')) return { ...tooling, ...workflows.get(basename(path)) };
	if (path.startsWith('remote-config/')) return sharedBuild;
	if (path === 'config.firebase.cjs') return { ...clients(), deploy: targets };
	if (path === 'config.functions.cjs') return functionsBuild;
	const script = path.startsWith('scripts/') && scriptChecks(path);
	// Unknown shared inputs must select all consumers.
	return script || { ...sharedBuild, shared: true };
}

export function selectChanges(paths) {
	// Each file contributes independently. Later files cannot undo an earlier selection.
	const checks = Array.from(paths, checksFor);
	const selected = (key, names = targets) => names.filter((name) => checks.some((check) => check[key]?.includes(name)));
	return {
		ui: selected('ui'),
		e2e: selected('e2e'),
		storybook: selected('storybook'),
		shared: checks.some((check) => check.shared),
		functions: checks.some((check) => check.functions),
		tooling: checks.some((check) => check.tooling),
		deploy: selected('deploy', [...targets, 'functions', 'rules']),
	};
}

export const uiTargets = (paths) => selectChanges(paths).ui;
export const functionsRequired = (paths) => selectChanges(paths).functions;

if (import.meta.main) {
	const paths = readFileSync(0, 'utf8').split(/\r?\n/).filter(Boolean);
	const result = process.argv[2] === '--functions' ? functionsRequired(paths) : { target: uiTargets(paths) };
	console.log(JSON.stringify(result));
}
