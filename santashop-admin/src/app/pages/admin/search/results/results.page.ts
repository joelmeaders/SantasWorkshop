import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RegistrationSearchIndex } from '@santashop/models';
import { LookupService } from '../../../../shared/services/lookup.service';
import { HeaderComponent } from '../../../../shared/components/header/header.component';

import { RouterLink } from '@angular/router';

import { addIcons } from 'ionicons';
import { backspaceOutline } from 'ionicons/icons';
import {
	IonRouterLink, IonContent, IonButton, IonSpinner, IonCardSubtitle, IonCardHeader,
	IonCardTitle, IonChip, IonList, IonItem, IonLabel, IonIcon,
} from '@ionic/angular/standalone';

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
		AdminTextPipe, HeaderComponent, RouterLink, IonRouterLink, IonContent, IonButton, IonSpinner,
		IonCardSubtitle, IonCardHeader, IonCardTitle, IonChip, IonList, IonItem, IonLabel, IonIcon,
	],
})
export class ResultsPage {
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

	constructor() {
		addIcons({ backspaceOutline });
	}

	public refresh(): void {
		this.searchService.refresh();
	}

	public ionViewWillLeave(): void {
		this.searchService.reset();
	}

	public setSortType(sort: SortFnType): void {
		this.sortBy.set(sort);
	}

	public reset(): void {
		this.searchService.reset();
	}
}
