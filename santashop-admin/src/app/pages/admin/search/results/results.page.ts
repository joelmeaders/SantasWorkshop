import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, computed, inject, signal, OnDestroy } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RegistrationSearchIndex } from '@santashop/models';
import { LookupService } from '../../../../shared/services/lookup.service';
import { HeaderComponent } from '../../../../shared/components/header/header.component';

import { RouterLink } from '@angular/router';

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

@Component({
	selector: 'admin-results',
	templateUrl: './results.page.html',
	styleUrls: ['./results.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, RouterLink,
	],
})
export class ResultsPage implements OnDestroy {
	private readonly searchService = inject(LookupService);

	public readonly sortLast = orderBy('lastName', 'firstName', 'zip');
	public readonly sortFirst = orderBy('firstName', 'lastName', 'zip');
	public readonly sortEmail = orderBy('emailAddress', 'lastName', 'firstName');
	protected readonly sorts = [
		{ label: 'Last, First, Zip', compare: this.sortLast },
		{ label: 'First, Last', compare: this.sortFirst },
		{ label: 'Email', compare: this.sortEmail },
	];

	public readonly sortBy = signal<SortFnType>(this.sortLast);
	public readonly state = toSignal(this.searchService.state$, {
		initialValue: { status: 'idle' } as const,
	});
	public readonly searchResults = computed(() => {
		const state = this.state();
		return state.status === 'ready'
			? [...state.results].sort(this.sortBy())
			: undefined;
	});

	public refresh(): void {
		this.searchService.refresh();
	}

	public ngOnDestroy(): void {
		this.searchService.reset();
	}

	public setSortType(sort: SortFnType): void {
		this.sortBy.set(sort);
	}

	public reset(): void {
		this.searchService.reset();
	}
}
