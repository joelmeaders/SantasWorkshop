import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PopoverController } from '@ionic/angular/standalone';
import { AuthService } from '@santashop/core/customer';
import * as fc from 'fast-check';
import { Subject } from 'rxjs';
import { expect, it } from 'vitest';
import { InternalHeaderComponent } from './internal-header.component';

it('keeps the name current across edits to the same account and clears it on sign-out', () => {
	const currentUser$ = new Subject<{ displayName: string } | null>();
	TestBed.configureTestingModule({
		providers: [
			InternalHeaderComponent,
			{ provide: AuthService, useValue: { currentUser$ } },
			{ provide: PopoverController, useValue: {} },
		],
	});
	const header = TestBed.inject(InternalHeaderComponent);
	const name = computed(() => header.user()?.displayName);
	fc.assert(
		fc.property(
			fc.uniqueArray(fc.string(), { minLength: 2, maxLength: 5 }),
			(names) => {
				const user = { displayName: '' };
				for (const displayName of names) {
					user.displayName = displayName;
					currentUser$.next(user);
					expect(name()).toBe(displayName);
				}
				currentUser$.next(null);
				expect(name()).toBeUndefined();
			},
		),
		{ seed: 20261213, numRuns: 10 },
	);
});
