import { createRequire } from 'node:module';
import { isDeepStrictEqual as equal } from 'node:util';
import { posix } from 'node:path';

// Reuse the YAML parser already installed with ESLint.
const require = createRequire(import.meta.url);
const { load } = createRequire(require.resolve('eslint'))('js-yaml');
const SHARED = 'scripts/__shared-input__';
const UI = 'santashop-core/__build-input__';
const E2E = 'firebase.e2e.json';
const STORYBOOK = '.storybook/__tooling__';
const projects = ['app', 'admin', 'core', 'models', 'functions', 'e2e'].map((name) => 'santashop-' + name);
const dependencyFields = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const metadata = ['description', 'author', 'license', 'keywords', 'homepage', 'repository', 'bugs'];

function keys(a = {}, b = {}) {
	return new Set([...Object.keys(a), ...Object.keys(b)]);
}

function changedKeys(a = {}, b = {}) {
	return [...keys(a, b)].filter((key) => !equal(a[key], b[key]));
}

function sameExcept(a, b, ignored) {
	return [...keys(a, b)].every((key) => ignored.includes(key) || equal(a[key], b[key]));
}

function projectInput(project) {
	if (project === 'santashop-e2e') return E2E;
	return projects.includes(project) ? `${project}/__build-input__` : SHARED;
}

function validationInput(project) {
	return project === 'santashop-e2e' ? E2E : `${project}/__config__.spec.ts`;
}

function dependencyInputs(project, name, field, readers) {
	if (project === '.') return rootDependencyImpact(name, readers, field);
	const testTool = field === 'devDependencies' &&
		/eslint|vitest|^globals$|^prettier$|^fast-check$|^playwright$|^@playwright\/test$|^@testing-library\//.test(name);
	return [testTool ? validationInput(project) : projectInput(project)];
}

function parse(text, yaml = false) {
	if (typeof text !== 'string' || !text.trim())
		throw new Error('Missing config content');
	const value = yaml ? load(text) : JSON.parse(text);
	if (!value || Array.isArray(value) || typeof value !== 'object')
		throw new Error('Expected a config object');
	return value;
}

function scriptImpact(name) {
	if (name === 'storybook:prepare') return [STORYBOOK, 'test-helpers/__tooling__'];
	if (['ci:ui:shared', 'ci:ui:test', 'test:browser:setup'].includes(name)) return ['test-helpers/__tooling__'];
	const parts = name.split(/[:-]/);
	if (parts.includes('storybook')) return [STORYBOOK];
	if (parts.includes('e2e')) {
		if (parts.includes('admin')) return ['santashop-e2e/tests/admin/__tooling__'];
		if (parts.includes('app') || parts.includes('public')) return ['santashop-e2e/tests/public/__tooling__'];
		return [E2E];
	}
	const project = projects.find((key) => parts.includes(key.slice('santashop-'.length)));
	if (!project) return [name.startsWith('emulators:') ? E2E : SHARED];
	const validation = parts.some((key) => key === 'test' || key === 'lint') &&
		!parts.some((key) => ['build', 'deploy', 'config'].includes(key));
	return [validation ? validationInput(project) : projectInput(project)];
}

function scriptInputs(project, before = {}, after = {}) {
	const changed = changedKeys(before, after);
	if (project !== '.') {
		return changed.map((name) => /^(?:pre|post)?(?:test|lint)(?::|$)/.test(name)
			? validationInput(project) : projectInput(project));
	}

	// Index both directions of a rename and walk each caller once. Validation-only changes
	// do not become runtime inputs just because a build command runs tests.
	const result = [];
	const pending = new Set();
	for (const name of changed) {
		const inputs = scriptImpact(name);
		result.push(...inputs);
		if (inputs.some((path) => !path.endsWith('__config__.spec.ts'))) pending.add(name);
	}
	if (!pending.size) return result;
	const callers = new Map();
	for (const scripts of [before, after]) {
		for (const [caller, command] of Object.entries(scripts)) {
			for (const [, callee] of command.matchAll(/(?:^|[\s;&|("'])\b(?:pnpm|npm)\s+(?:run\s+)?([\w:.-]+)/g)) {
				if (!callers.has(callee)) callers.set(callee, new Set());
				callers.get(callee).add(caller);
			}
		}
	}
	for (const name of pending) {
		for (const caller of callers.get(name) ?? []) {
			if (pending.has(caller)) continue;
			pending.add(caller);
			// Aggregate tests do not make unrelated sibling suites relevant.
			result.push(...scriptImpact(caller).filter((path) => path === SHARED || path.endsWith('__build-input__')));
		}
	}
	return result;
}

function* manifests(readers, targets) {
	for (const read of readers.filter(Boolean)) {
		for (const project of targets) {
			const text = read(project === '.' ? 'package.json' : `${project}/package.json`);
			if (text) yield [project, parse(text)];
		}
	}
}

function rootDependencyImpact(name, readers, field) {
	if (name === 'fast-check' && field === 'devDependencies')
		return [
			'test-helpers/__tooling__',
			'santashop-functions/__config__.spec.ts',
		];
	if (/storybook|^@types\/react$|^react(?:-dom)?$/.test(name))
		return [STORYBOOK];
	if (
		/^(?:@axe-core\/playwright|@playwright\/test|wait-on|concurrently)$/.test(
			name,
		)
	)
		return [E2E];
	if (/eslint|^globals$|^prettier$/.test(name)) return ['eslint.config.js'];
	if (/vitest|^playwright$/.test(name)) return ['test-helpers/__tooling__'];
	// These tools build the Angular applications from the root importer.
	if (
		/^@angular\/(?:build|cli|compiler|compiler-cli)$|^@ionic\/angular-toolkit$|^@analogjs\/|^(?:typescript|ts-node|ng-packagr|sass|esbuild|vite)$/.test(
			name,
		)
	)
		return [UI];
	const consumers = new Set();
	const targets = projects.filter((project) => project !== 'santashop-functions');
	for (const [project, manifest] of manifests(readers, targets)) {
		if (dependencyFields.some((key) => manifest[key]?.[name] !== undefined)) consumers.add(projectInput(project));
	}
	if (consumers.size) return [...consumers];
	return [name.startsWith('@angular/') ? UI : SHARED];
}

function packageImpact(project, before, after, readers) {
	const root = project === '.';
	const result = [];
	for (const key of changedKeys(before, after)) {
		if (metadata.includes(key) || key === (root ? 'version' : 'contributors')) continue;
		if (key === 'scripts') {
			result.push(...scriptInputs(project, before.scripts, after.scripts));
		} else if (dependencyFields.includes(key)) {
			for (const name of changedKeys(before[key], after[key]))
				result.push(...dependencyInputs(project, name, key, readers));
		} else if (root && key === 'pnpm' && sameExcept(before.pnpm ?? {}, after.pnpm ?? {}, ['overrides'])) {
			const [oldLock, newLock] = readers.map((read) => read?.('pnpm-lock.yaml'));
			result.push(...(oldLock && newLock ? lockImpact(parse(oldLock, true), parse(newLock, true), readers) : [SHARED]));
		} else result.push(projectInput(project));
	}
	return result;
}

function angularImpact(before, after) {
	const sections = ['architect', 'targets'];
	const result = sameExcept(before, after, ['projects']) ? [] : [UI];
	for (const name of changedKeys(before.projects, after.projects)) {
		const a = before.projects?.[name] ?? {};
		const b = after.projects?.[name] ?? {};
		if (!sameExcept(a, b, sections)) result.push(projectInput(name));
		for (const section of sections) {
			for (const target of changedKeys(a[section], b[section])) {
				if (target.includes('storybook')) result.push(STORYBOOK);
				else if (['test', 'lint'].includes(target)) result.push(`${name}/__config__.spec.ts`);
				else result.push(projectInput(name));
			}
		}
	}
	return result;
}

function hostingMap(hosting) {
	const entries = hosting
		? Array.isArray(hosting)
			? hosting
			: [hosting]
		: [];
	const result = {};
	for (const entry of entries) {
		const name = entry.target ?? entry.site;
		if (!name || result[name])
			throw new Error('Hosting target is missing or duplicated');
		result[name] = entry;
	}
	return result;
}

function firebaseImpact(before, after) {
	const result = [];
	for (const key of changedKeys(before, after)) {
		if (key === 'hosting') {
			for (const target of changedKeys(
				hostingMap(before.hosting),
				hostingMap(after.hosting),
			))
				result.push(projectInput(target));
		} else if (key === 'functions')
			result.push(projectInput('santashop-functions'));
		else if (key === 'emulators') result.push(E2E);
		else if (['firestore', 'storage', 'database'].includes(key)) {
			const entries = [before[key], after[key]].flat().filter(Boolean);
			const files = entries
				.flatMap((entry) => [entry.rules, entry.indexes])
				.filter(Boolean);
			result.push(...(files.length ? files : [SHARED]));
		} else result.push(SHARED);
	}
	return result;
}

function catalogImpact(name, dependency, readers) {
	const expected = name === 'default' ? ['catalog:', 'catalog:default'] : [`catalog:${name}`];
	const consumers = new Set();
	let foundManifest = false;
	for (const [project, manifest] of manifests(readers, ['.', ...projects])) {
		foundManifest = true;
		for (const field of dependencyFields) {
			if (!expected.includes(manifest[field]?.[dependency])) continue;
			for (const input of dependencyInputs(project, dependency, field, readers)) consumers.add(input);
		}
	}
	if (foundManifest) return [...consumers];
	return [name === 'functions' ? projectInput('santashop-functions') : SHARED];
}

function catalogChanges(a = {}, b = {}, readers) {
	const result = [];
	for (const name of changedKeys(a, b)) {
		for (const dependency of changedKeys(a[name], b[name]))
			result.push(...catalogImpact(name, dependency, readers));
	}
	return result;
}

function workspaceImpact(before, after, readers) {
	const catalogs = (value) => ({
		...value.catalogs,
		default: value.catalog ?? value.catalogs?.default ?? {},
	});
	const result = catalogChanges(catalogs(before), catalogs(after), readers);
	if (!sameExcept(before, after, ['catalog', 'catalogs'])) result.push(SHARED);
	return result;
}

// Include the resolved graph, peer variants, and package integrity. A transitive
// update can change an artifact even when its importer version did not change.
function dependencyClosure(lock, importer, dependency, entry) {
	if (entry === undefined) return undefined;
	const seen = new Map();
	function visit(name, reference, from) {
		const version =
			typeof reference === 'object' ? reference.version : reference;
		if (typeof version !== 'string')
			throw new Error('Missing locked dependency version');
		if (version.startsWith('link:')) {
			const linked = posix.normalize(posix.join(from, version.slice(5)));
			const key = `importer:${linked}`;
			if (seen.has(key)) return;
			const target = lock.importers?.[linked];
			if (!target) throw new Error(`Missing linked importer ${linked}`);
			seen.set(key, target);
			for (const field of dependencyFields)
				for (const [child, ref] of Object.entries(target[field] ?? {}))
					visit(child, ref, linked);
			return;
		}
		const candidates = [`${name}@${version}`, version.replace(/^npm:/, '')];
		const key = candidates.find(
			(candidate) => lock.snapshots?.[candidate] !== undefined,
		);
		if (!key) throw new Error(`Missing locked snapshot ${name}@${version}`);
		if (seen.has(key)) return;
		const snapshot = lock.snapshots[key];
		const packageKey = key.split('(')[0];
		const metadata = lock.packages?.[packageKey];
		if (!metadata) throw new Error(`Missing locked package ${packageKey}`);
		seen.set(key, { snapshot, metadata });
		for (const field of ['dependencies', 'optionalDependencies']) {
			for (const [child, ref] of Object.entries(snapshot[field] ?? {}))
				visit(child, ref, from);
		}
	}
	visit(dependency, entry, importer);
	return { entry, graph: seen };
}

function lockImpact(before, after, readers) {
	if (String(before.lockfileVersion) !== '9.0' || String(after.lockfileVersion) !== '9.0') return [SHARED];
	// Overrides are accounted for through the resulting resolved dependency graph.
	const ignored = ['importers', 'packages', 'snapshots', 'catalogs', 'overrides'];
	const result = sameExcept(before, after, ignored) ? [] : [SHARED];
	for (const name of keys(before.importers ?? {}, after.importers ?? {})) {
		const a = before.importers?.[name] ?? {};
		const b = after.importers?.[name] ?? {};
		if (!sameExcept(a, b, dependencyFields)) result.push(projectInput(name));
		for (const field of dependencyFields) {
			for (const dependency of keys(a[field] ?? {}, b[field] ?? {})) {
				const previous = dependencyClosure(before, name, dependency, a[field]?.[dependency]);
				const current = dependencyClosure(after, name, dependency, b[field]?.[dependency]);
				if (!equal(previous, current)) result.push(...dependencyInputs(name, dependency, field, readers));
			}
		}
	}
	return [...result, ...catalogChanges(before.catalogs, after.catalogs, readers)];
}

const handlers = new Map([
	['angular.json', angularImpact],
	['firebase.json', firebaseImpact],
	['pnpm-workspace.yaml', workspaceImpact],
	['pnpm-lock.yaml', lockImpact],
	['package.json', packageImpact.bind(null, '.')],
	...projects.map((name) => [`${name}/package.json`, packageImpact.bind(null, name)]),
]);

export const isImpactConfig = (path) => handlers.has(path);

/** Convert a config diff into ordinary paths that the CI selector understands. */
export function configImpact(path, beforeText, afterText, readBefore, readAfter) {
	const handler = handlers.get(path);
	if (!handler) return null;
	try {
		const yaml = path.endsWith('.yaml');
		const result = handler(parse(beforeText, yaml), parse(afterText, yaml), [readBefore, readAfter]);
		return [...new Set(result)].sort((a, b) => a < b ? -1 : Number(a > b));
	} catch {
		// Missing history, unsupported lock references, and malformed config must
		// select checks instead of silently skipping a potentially affected unit.
		return [SHARED];
	}
}
