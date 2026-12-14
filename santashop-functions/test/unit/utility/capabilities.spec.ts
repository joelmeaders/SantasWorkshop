import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { CallableRequest } from 'firebase-functions/v2/https';
import {
	canCheckInToken,
	isAdminToken,
	isOwnerToken,
	requireOwner,
	requireRecentAuthentication,
} from '../../../src/utility/capabilities';

const request = (
	token?: Record<string, unknown>,
	uid = 'owner-1',
): CallableRequest<unknown> =>
	({
		data: {},
		...(token ? { auth: { uid, token } } : {}),
	}) as CallableRequest<unknown>;

it('grants only the capabilities implied by owner and role claims', () => {
	const roles = fc.array(fc.constantFrom('admin', 'checkin', 'other', null), {
		maxLength: 6,
	});
	fc.assert(
		fc.property(fc.boolean(), roles, (owner, roles) => {
			const token = { owner, roles, admin: true };
			expect(isOwnerToken(token)).toBe(owner);
			expect(isAdminToken(token)).toBe(owner || roles.includes('admin'));
			expect(canCheckInToken(token)).toBe(
				owner || roles.includes('admin') || roles.includes('checkin'),
			);
			if (owner)
				expect(requireOwner(request(token))).toEqual({
					uid: 'owner-1',
					token,
				});
			else
				expect(() => requireOwner(request(token))).toThrow(
					expect.objectContaining({ code: 'permission-denied' }),
				);
		}),
		{
			seed: 20261213,
			examples: [
				[false, []],
				[false, ['admin', 'checkin']],
			],
		},
	);
	expect(() => requireOwner(request())).toThrow(
		expect.objectContaining({ code: 'unauthenticated' }),
	);
});
it('accepts authentication ages from zero through five minutes inclusive', () => {
	const now = new Date('2026-07-30T12:00:00Z');
	fc.assert(
		fc.property(fc.option(fc.integer({ min: -100, max: 600 })), (age) => {
			const token =
				age === null ? {} : { auth_time: now.getTime() / 1000 - age };
			const verify = (): void => requireRecentAuthentication(token, now);
			if (age !== null && age >= 0 && age <= 300)
				expect(verify).not.toThrow();
			else
				expect(verify).toThrow(
					expect.objectContaining({ code: 'failed-precondition' }),
				);
		}),
		{ seed: 20261213, examples: [[null], [-1], [0], [300], [301]] },
	);
});
