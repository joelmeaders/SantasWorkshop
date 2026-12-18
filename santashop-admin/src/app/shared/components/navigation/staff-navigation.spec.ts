import { isOwnerToken, isAdminToken } from '@santashop/models';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppStateService, AuthService, StaffAccess } from '@santashop/core/admin/firestore';
import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import {
	REGISTRATION_REVIEW_READER,
	type ReviewClaims,
} from '../../../pages/admin/stats/registration-review/registration-review-reader';
import { StaffNavigation } from './staff-navigation';

it('keeps the landing page and sidebar in sync with registration review access as staff claims change', async () => {
	const claims = signal<ReviewClaims>({});
	const logout = vi.fn();
	const isOwner = computed(() => isOwnerToken(claims()));
	const isAdmin = computed(() => isAdminToken(claims()));
	TestBed.configureTestingModule({
		providers: [
			StaffNavigation,
			{ provide: REGISTRATION_REVIEW_READER, useValue: {} },
			{
				provide: AuthService, useValue: { logout },
			},
			{
				provide: StaffAccess,
				useValue: {
					isAdmin, isOwner,
					claims,
				},
			},
			{
				provide: AppStateService,
				useValue: {
					checkinEnabled: signal(true),
					onsiteRegistrationEnabled: signal(true),
					preRegistrationEnabled: signal(false),
				},
			},
		],
	});
	const navigation = TestBed.inject(StaffNavigation);
	fc.assert(
		fc.property(
			fc.boolean(),
			fc.subarray(['admin', 'registration-review', 'checkin']),
			(owner, roles) => {
				claims.set({ owner, roles });
				const delegated =
					roles.includes('admin') &&
					roles.includes('registration-review');
				for (const sections of [navigation.landing(), navigation.sidebar()]) {
					const links = sections.flatMap(section => section.links);
					expect(links.some(link => link.path === 'stats/registration-review')).toBe(owner || delegated);
					expect(links.some(link => link.path === 'users')).toBe(owner || roles.includes('admin'));
					expect(links.some(link => link.path === 'app-settings')).toBe(owner);
					expect(links.find(link => link.path === 'pre-registration')?.enabled?.())
						.toBe(owner || roles.includes('admin') ? false : undefined);
				}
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
	await navigation.signOut();
	expect(logout).toHaveBeenCalledOnce();
});
