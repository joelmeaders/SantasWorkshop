import { computed, signal, type Signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map, type Observable } from 'rxjs';

type ReadState<T> =
	| { status: 'loading'; data?: undefined }
	| { status: 'error'; data?: undefined }
	| { status: 'ready'; data: T };

export abstract class RefreshableReport {
	private readonly revision = signal(0);

	protected load<K, T>(key: Signal<K>, read: (key: K) => Observable<T>): Signal<ReadState<T>> {
		// Even a retry of the same selection must supersede an in-flight read.
		const result = rxResource({
			params: () => ({ key: key(), revision: this.revision() }),
			stream: ({ params }) => read(params.key).pipe(map((data) => ({ status: 'ready' as const, data }))),
		});
		return computed<ReadState<T>>(() =>
			result.error() ? { status: 'error' } : result.value() ?? { status: 'loading' },
		);
	}

	public refresh(): void {
		this.revision.update((n) => n + 1);
	}
}
