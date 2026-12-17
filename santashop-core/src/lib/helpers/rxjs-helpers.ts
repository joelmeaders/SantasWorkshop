import { filter, map, type OperatorFunction } from 'rxjs';

export type NullishT<T> = null | undefined | T;

export function inputIsNotNullOrUndefinedTypeGuard<T>(input: NullishT<T>): input is NonNullable<T> {
	return input != null;
}

export function filterNil<T>(): OperatorFunction<NullishT<T>, NonNullable<T>> {
	return filter(inputIsNotNullOrUndefinedTypeGuard<T>);
}

export function pluckFilterNil<T, K extends keyof T>(key: K): OperatorFunction<NullishT<T>, NonNullable<T[K]>> {
	return source => source.pipe(map(value => value?.[key]), filterNil());
}
