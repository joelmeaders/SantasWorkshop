import { of } from 'rxjs';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RegistrationSearchIndex } from '@santashop/models';
import { LookupService } from '../../../../shared/services/lookup.service';

type SortFnType = (a: RegistrationSearchIndex, b: RegistrationSearchIndex) => number;

function orderBy(...fields: (keyof RegistrationSearchIndex)[]): SortFnType {
	return (a, b) => {
		for (const field of fields) {
			const comparison = (a[field] ?? '').localeCompare(b[field] ?? '');
			if (comparison) return comparison;
		}
		return 0;
	};
}

@Injectable()
export class SearchResults {
	public readonly lookup = inject(LookupService);
	private readonly request = rxResource({
		params: this.lookup.criteria,
		// An explicit idle request cancels the previous subscription, including a stalled read.
		stream: ({ params }) => params ? this.lookup.matches(params) : of(undefined),
	});
	public readonly status = computed(() => this.lookup.criteria() ? this.request.status() : 'idle');
	public readonly results = computed(() => this.request.hasValue()
		? [...this.request.value()].sort(this.sortBy()) : undefined);

	constructor() {
		inject(DestroyRef).onDestroy(() => this.lookup.reset());
	}

	public readonly sortLast = orderBy('lastName', 'firstName', 'zip');
	public readonly sortFirst = orderBy('firstName', 'lastName', 'zip');
	public readonly sortEmail = orderBy('emailAddress', 'lastName', 'firstName');
	public readonly sorts = [
		{ label: 'Last, First, Zip', compare: this.sortLast },
		{ label: 'First, Last', compare: this.sortFirst },
		{ label: 'Email', compare: this.sortEmail },
	];

	public readonly sortBy = signal<SortFnType>(this.sortLast);
}
