import { type Mocked, vi } from 'vitest';

export type Spied<T> = Mocked<T>;

export function createMock<T>(methods: readonly (keyof T)[]): Mocked<T> {
	const mock: Record<string, unknown> = {};
	for (const method of methods) {
		mock[String(method)] = vi.fn();
	}
	return mock as Mocked<T>;
}

export function deferred<T = void>(): {
	promise: Promise<T>;
	resolve: (value: T) => void;
	reject: (error: unknown) => void;
} {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((done, fail) => {
		resolve = done;
		reject = fail;
	});
	return { promise, resolve, reject };
}
