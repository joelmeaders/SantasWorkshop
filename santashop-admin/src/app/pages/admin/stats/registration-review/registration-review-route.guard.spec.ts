import fc from 'fast-check';
import { Injector, runInInjectionContext } from '@angular/core';
import {
	type ActivatedRouteSnapshot,
	Router,
	type RouterStateSnapshot,
} from '@angular/router';
import { StaffAccess } from '@santashop/core/admin';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { registrationReviewGuard } from './registration-review-route.guard';
import {
	REGISTRATION_REVIEW_READER,
	canReadRegistrationReview,
	type ReviewClaims,
} from './registration-review-reader';

const landing = { testUrl: '/admin/landing' };
const route = {} as ActivatedRouteSnapshot;
const snapshot = {} as RouterStateSnapshot;

async function evaluateGuard(
	claims: ReviewClaims | undefined,
	readerEnabled = true,
): Promise<unknown> {
	const createUrlTree = vi.fn(() => landing);
	const injector = Injector.create({
		providers: [
			{ provide: Router, useValue: { createUrlTree } },
			{ provide: StaffAccess, useValue: { claimsResolved$: of(claims) } },
			...(readerEnabled
				? [{ provide: REGISTRATION_REVIEW_READER, useValue: {} }]
				: []),
		],
	});
	const result = runInInjectionContext(injector, () =>
		registrationReviewGuard(route, snapshot),
	);
	expect(createUrlTree).toHaveBeenCalledWith(['/admin/landing']);
	return isObservable(result) ? firstValueFrom(result) : result;
}

it('requires owner or delegated admin claims and a reader for route access', async () => {
	const roles = fc.array(
		fc.constantFrom('admin', 'checkin', 'registration-review', 'other'),
		{ maxLength: 8 },
	);
	await fc.assert(
		fc.asyncProperty(fc.boolean(), roles, async (owner, roles) => {
			const claims = { owner, roles };
			const allowed =
				owner ||
				(roles.includes('admin') &&
					roles.includes('registration-review'));
			expect(canReadRegistrationReview(claims)).toBe(allowed);
			expect(await evaluateGuard(claims)).toBe(allowed ? true : landing);
			expect(await evaluateGuard(claims, false)).toBe(landing);
		}),
		{
			seed: 20261213,
			numRuns: 40,
			examples: [
				[false, ['admin', 'registration-review']],
				[false, ['admin']],
				[false, ['registration-review']],
				[false, ['checkin', 'registration-review']],
			],
		},
	);
});
it('fails closed for missing or malformed claims', async () => {
	for (const claims of [
		undefined,
		{ owner: 'true', roles: 'admin registration-review' },
		{ owner: true },
	]) {
		const allowed = claims?.owner === true;
		expect(canReadRegistrationReview(claims)).toBe(allowed);
		expect(await evaluateGuard(claims)).toBe(allowed ? true : landing);
	}
});
