import type { EmailTemplateFieldDefinition } from './email-template';

const fieldPath = /^[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*$/;
const blocked = new Set(['__proto__', 'constructor', 'prototype']);
const invalidSyntax = 'Only plain Handlebars placeholders like {{field}} are supported.';

export function isSafeFieldPath(path: string): boolean {
	return fieldPath.test(path) && path.split('.').every((part) => !blocked.has(part));
}

// Discovery keeps working while the editor contains incomplete markup.
// Rendering and delivery require every token to be a complete, safe path.
export function templateFieldNames(contents: readonly string[], mode: 'strict' | 'draft'): string[] {
	const names = new Set<string>();
	for (const content of contents) {
		if (typeof content !== 'string') throw new TypeError('Template content must be a string.');
		let cursor = 0;
		while (cursor < content.length) {
			const open = content.indexOf('{{', cursor);
			if (mode === 'strict') {
				const stray = content.indexOf('}}', cursor);
				if (stray >= 0 && (open < 0 || stray < open)) throw new Error(invalidSyntax);
			}
			if (open < 0) break;

			const close = content.indexOf('}}', open + 2);
			if (close < 0) {
				if (mode === 'strict') throw new Error(invalidSyntax);
				break;
			}
			cursor = close + 2;
			const name = content.slice(open + 2, close).trim();
			if (mode === 'strict' && (content[cursor] === '}' || !isSafeFieldPath(name))) {
				throw new Error(invalidSyntax);
			}
			if (fieldPath.test(name)) names.add(name);
		}
	}
	return [...names];
}

export function getTemplateValue(data: object, path: string): unknown {
	if (!isSafeFieldPath(path)) return undefined;
	let current: unknown = data;
	for (const part of path.split('.')) {
		if (!current || typeof current !== 'object' || Array.isArray(current) || !Object.hasOwn(current, part)) {
			return undefined;
		}
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

export function setTemplateValue(data: Record<string, unknown>, path: string, value: string): void {
	if (!isSafeFieldPath(path)) return;
	const parts = path.split('.');
	let current = data;
	for (const key of parts.slice(0, -1)) {
		const next = Object.hasOwn(current, key) ? current[key] : undefined;
		if (!next || typeof next !== 'object' || Array.isArray(next)) current[key] = {};
		current = current[key] as Record<string, unknown>;
	}
	current[parts[parts.length - 1]] = value;
}

export function templateSamples(fields: readonly EmailTemplateFieldDefinition[]): Record<string, unknown> {
	const data = {};
	for (const field of fields) setTemplateValue(data, field.name, field.sampleValue);
	return data;
}

export function interpolateTemplate(
	template: string, data: object, format: (value: unknown) => string,
): string {
	return template.replace(/{{\s*([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)*)\s*}}/g,
		(_, field: string) => format(getTemplateValue(data, field)));
}
