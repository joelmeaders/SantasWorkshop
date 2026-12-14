import { TestBed } from '@angular/core/testing';
import { AppStateService, AuthService } from '@santashop/core/admin/firestore';
import * as fc from 'fast-check';
import { BehaviorSubject, of } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { LandingPage } from '../../../pages/admin/landing/landing.page';
import {
	REGISTRATION_REVIEW_READER,
	type ReviewClaims,
} from '../../../pages/admin/stats/registration-review/registration-review-reader';
import { AdminNavigationComponent } from './admin-navigation.component';

it('keeps the landing page and sidebar in sync with registration review access as staff claims change', async () => {
	const claimsResolved$ = new BehaviorSubject<ReviewClaims>({});
	const logout = vi.fn();
	TestBed.configureTestingModule({
		providers: [
			LandingPage,
			AdminNavigationComponent,
			{ provide: REGISTRATION_REVIEW_READER, useValue: {} },
			{
				provide: AuthService,
				useValue: {
					isAdmin$: of(false),
					isOwner$: of(false),
					claimsResolved$,
					logout,
				},
			},
			{
				provide: AppStateService,
				useValue: {
					checkinEnabled$: of(true),
					onsiteRegistrationEnabled$: of(true),
					preRegistrationEnabled$: of(false),
				},
			},
		],
	});
	const pages = [
		TestBed.inject(LandingPage),
		TestBed.inject(AdminNavigationComponent),
	];
	fc.assert(
		fc.property(
			fc.boolean(),
			fc.subarray(['admin', 'registration-review', 'checkin']),
			(owner, roles) => {
				claimsResolved$.next({ owner, roles });
				const delegated =
					roles.includes('admin') &&
					roles.includes('registration-review');
				for (const page of pages)
					expect(page.showRegistrationReview()).toBe(
						owner || delegated,
					);
			},
		),
		{
			seed: 20261213,
			numRuns: 20,
			examples: [
				[true, []],
				[false, ['admin']],
				[false, ['admin', 'registration-review']],
				[false, ['checkin']],
			],
		},
	);
	for (const page of pages) await page.signOut();
	expect(logout).toHaveBeenCalledTimes(pages.length);
});
