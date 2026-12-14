import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserRecord } from 'firebase-admin/auth';
import admin from '../../../src/firebase-admin';
import {
	getAdminShopperAccess,
	getShopperAccessStatus,
	setShopperAccess,
} from '../../../src/fn/shopperAccess';
import { createCallableRequest } from '../../helpers/callable-context';
import { reviewStore } from '../helpers/review-store.unit-helper';

describe('shopper access', () => {
	const uid = 'shopper';
	const actor = { uid: 'manager', roles: ['admin'] };
	const disable = {
		uid,
		disabled: true,
		reason: 'duplicate-registration',
		evidenceId: 'scan',
	};
	const registration = { registrationSubmittedOn: new Date() };
	let store: ReturnType<typeof reviewStore>;
	beforeEach(() => {
		store = reviewStore();
		vi.spyOn(admin.auth(), 'getUser').mockResolvedValue({
			uid,
		} as UserRecord);
		store.records.set('registrations/shopper', registration);
		store.records.set('users/shopper', {});
		store.records.set('registrationScanAttempts/scan', { customerId: uid });
	});
	it('shows only outstanding tickets to disabled shoppers', async () => {
		store.records.set('shopperAccess/shopper', { disabled: true });
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				async (submitted, cancelled, checked) => {
					store.records.set('registrations/shopper', {
						registrationSubmittedOn: submitted ? new Date() : null,
						cancelledOn: cancelled ? new Date() : null,
						hasCheckedIn: checked,
					});
					expect(
						await getShopperAccessStatus(
							createCallableRequest({}, { uid }),
						),
					).toEqual({
						disabled: true,
						hasActiveRegistration:
							submitted && !cancelled && !checked,
					});
				},
			),
			{ seed: 20261213, numRuns: 40 },
		);
	});
	it('records one audit per access transition and preserves evidence on clearance', async () => {
		const initial = new Map(store.records);
		await fc.assert(
			fc.asyncProperty(
				fc.array(fc.boolean(), { maxLength: 10 }),
				async (actions) => {
					store.records.clear();
					initial.forEach((value, key) =>
						store.records.set(key, value),
					);
					let transitions = 0;
					let previous = false;
					for (const disabled of [...actions, true, true, false]) {
						await setShopperAccess(
							createCallableRequest(
								disabled ? disable : { uid, disabled },
								actor,
							),
						);
						if (disabled !== previous) transitions++;
						previous = disabled;
					}
					const audit = 'shopperAccess/shopper/audit/';
					expect(
						[...store.records.keys()].filter(
							(key) =>
								key.startsWith(audit) &&
								key !== audit + 'current',
						),
					).toHaveLength(transitions);
					expect(store.records.get(audit + 'current')).toMatchObject({
						disabled: false,
						reason: disable.reason,
						evidenceId: 'scan',
						disposition: 'reviewed-and-cleared',
					});
					expect(
						await getShopperAccessStatus(
							createCallableRequest({}, { uid }),
						),
					).toEqual({
						disabled: false,
						hasActiveRegistration: false,
					});
				},
			),
			{ seed: 20261213, numRuns: 25 },
		);
	});
	it('returns only the current audit to administrators with an ISO timestamp', async () => {
		const updatedAt = new Date('2025-12-01T00:00:00Z');
		store.records.set('shopperAccess/shopper/audit/current', {
			...disable,
			updatedAt: { toDate: () => updatedAt },
			updatedBy: 'manager',
			private: 'hidden',
		});
		store.records.set('shopperAccess/shopper', { disabled: true });
		const result = await getAdminShopperAccess(
			createCallableRequest({ uid }, actor),
		);
		expect(result.audit).toMatchObject({
			updatedBy: 'manager',
			updatedAt: updatedAt.toISOString(),
			evidenceId: 'scan',
		});
		expect(result.audit).not.toHaveProperty('private');
	});
	it.each([
		['staff/shopper', {}, 'permission-denied'],
		[
			'registrationScanAttempts/scan',
			{ customerId: 'other' },
			'invalid-argument',
		],
		['registrations/shopper', {}, 'failed-precondition'],
	] as const)(
		'rejects an ineligible target or mismatched record at %s',
		async (path, data, code) => {
			store.records.set(path, data);
			await expect(
				setShopperAccess(createCallableRequest(disable, actor)),
			).rejects.toMatchObject({ code });
			expect(store.records.has('shopperAccess/shopper')).toBe(false);
		},
	);
	it('denies check-in staff both audit and mutation access', async () => {
		const staff = { roles: ['checkin'] };
		await expect(
			getAdminShopperAccess(createCallableRequest({ uid }, staff)),
		).rejects.toMatchObject({ code: 'permission-denied' });
		await expect(
			setShopperAccess(createCallableRequest(disable, staff)),
		).rejects.toMatchObject({ code: 'permission-denied' });
	});
	it.each([
		{ uid: 'bad/id' },
		{ disabled: 1 },
		{ reason: 'unknown' },
		{ reason: 'both-parents-registered-same-children' },
		{ disabled: false },
		{ evidenceId: 'other/scan' },
	])('rejects invalid access changes %j', async (changes) => {
		await expect(
			setShopperAccess(
				createCallableRequest({ ...disable, ...changes }, actor),
			),
		).rejects.toMatchObject({ code: 'invalid-argument' });
	});
});
