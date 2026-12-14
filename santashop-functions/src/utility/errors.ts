function stringify(value: unknown): string {
	// Track the current path only. Two fields may legitimately refer to the same object.
	const parents: object[] = [];
	return JSON.stringify(value, function (this: object, _key: string, item: unknown): unknown {
		if (typeof item === 'bigint') return item.toString();
		if (!item || typeof item !== 'object') return item;
		while (parents.length && parents.at(-1) !== this) parents.pop();
		if (parents.includes(item)) return '[Circular]';
		parents.push(item);
		return item;
	});
}

function toScalarString(value: unknown): string {
	return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
		? String(value) : stringify(value);
}

function errorField(error: unknown, key: 'code' | 'message' | 'status'): string | undefined {
	if (typeof error !== 'object' || !error) return undefined;
	const value = (error as Record<string, unknown>)[key];
	return value === undefined ? undefined : toScalarString(value);
}

export const getErrorCode = (error: unknown): string | undefined => errorField(error, 'code');
export const getErrorStatus = (error: unknown): string | undefined => errorField(error, 'status');
export const getErrorMessage = (error: unknown): string => errorField(error, 'message') ?? toScalarString(error);

export function serializeError(error: unknown): string {
	return stringify(error instanceof Error
		? { name: error.name, message: error.message, stack: error.stack }
		: error);
}
