import type { Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject, catchError, defer, map, of, startWith, switchMap, type Observable } from 'rxjs';

type ReadState<T> =
	| { status: 'loading'; data?: undefined }
	| { status: 'error'; data?: undefined }
	| { status: 'ready'; data: T };

export function readOn<K, T>(changes: Observable<K>, query: (key: K) => Observable<T>): Observable<ReadState<T>> {
	const loading: ReadState<T> = { status: 'loading' };
	return changes.pipe(
		switchMap((key) => defer(() => query(key)).pipe(
			map((data): ReadState<T> => ({ status: 'ready', data })),
			startWith(loading),
			catchError(() => of<ReadState<T>>({ status: 'error' })),
		)),
	);
}

export abstract class RefreshableReport {
	protected readonly refreshRequests = new BehaviorSubject<void>(undefined);

	protected load<T>(query: () => Observable<T>): Signal<ReadState<T>> {
		return this.loadOn(this.refreshRequests, query);
	}

	protected loadOn<K, T>(changes: Observable<K>, query: (key: K) => Observable<T>): Signal<ReadState<T>> {
		return toSignal(readOn(changes, query), { initialValue: { status: 'loading' } as const });
	}

	public refresh(): void {
		this.refreshRequests.next();
	}

	public ionViewWillEnter(): void {
		this.refresh();
	}
}
