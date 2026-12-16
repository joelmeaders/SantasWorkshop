import * as fc from 'fast-check';
import { beforeEach, expect, it, vi } from 'vitest';
import type {
	CreateStaffUser,
	StaffRole,
	UpdateStaffUser,
} from '@santashop/models';
import { createCallableRequest as request } from '../../helpers/callable-context';
import {
	createStaffAdminMock,
	loadStaffAdminHandlers,
	type StaffAdminMock,
} from '../helpers/staff-admin.unit-helper';

const admin = { roles: ['admin', 'checkin'] };
const owner = { owner: true };
const uid = 'staff-1';
const profile: CreateStaffUser = {
	emailAddress: 'staff@example.com',
	displayName: 'Staff Member',
	password: 'Password123!',
	roles: ['checkin'],
};
const target = { uid };
const permission = { code: 'permission-denied' };
const invalid = { code: 'invalid-argument' };
const blocked = { code: 'failed-precondition' };
let db: StaffAdminMock;
let api: Awaited<ReturnType<typeof loadStaffAdminHandlers>>;
beforeEach(async () => {
	db = createStaffAdminMock();
	api = await loadStaffAdminHandlers(db);
	db.createUser.mockResolvedValue(target);
	db.setDocSnapshot('staff/' + uid, {
		uid,
		roles: ['checkin'],
		disabled: false,
	});
});

it('denies every staff mutation to callers without administrative access', async () => {
	const roles = fc.subarray(['checkin', 'registration-review']);
	await fc.assert(
		fc.asyncProperty(roles, async (roles) => {
			const caller = { roles };
			await expect(
				api.callableCreateStaffUser(request(profile, caller)),
			).rejects.toMatchObject(permission);
			await expect(
				api.callableUpdateStaffUser(
					request({ ...target, displayName: 'New Name' }, caller),
				),
			).rejects.toMatchObject(permission);
			await expect(
				api.callableDeleteStaffUser(request(target, caller)),
			).rejects.toMatchObject(permission);
			expect(db.createUser).not.toHaveBeenCalled();
			expect(db.updateUser).not.toHaveBeenCalled();
			expect(db.deleteUser).not.toHaveBeenCalled();
		}),
		{ seed: 20261213, numRuns: 8, examples: [[[]]] },
	);
});

it('only updates or deletes an existing staff ID', async () => {
	const { callableUpdateStaffUser: update, callableDeleteStaffUser: remove } =
		api;
	await fc.assert(
		fc.asyncProperty(fc.uuid(), async (id) => {
			for (const uid of ['', id]) {
				const error = uid ? { code: 'not-found' } : invalid;
				await expect(
					update(request({ uid, displayName: 'Nope' }, admin)),
				).rejects.toMatchObject(error);
				await expect(
					remove(request({ uid }, admin)),
				).rejects.toMatchObject(error);
			}
		}),
		{ seed: 20261213, numRuns: 8, examples: [['customer-123']] },
	);
});

it('protects owners and prevents self-deletion', async () => {
	const { callableUpdateStaffUser: update, callableDeleteStaffUser: remove } =
		api;
	db.setUserClaims(uid, { ...owner, ...admin });
	await expect(
		update(request({ uid, roles: ['checkin'] }, admin)),
	).rejects.toMatchObject(permission);
	expect(db.setCustomUserClaims).not.toHaveBeenCalled();
	await expect(remove(request(target, admin))).rejects.toMatchObject(blocked);
	db.setUserClaims(uid, { roles: ['checkin'] });
	await expect(
		remove(request(target, { ...admin, uid })),
	).rejects.toMatchObject(blocked);
	expect(db.deleteUser).not.toHaveBeenCalled();
});

it('rejects missing roles, blank names and short passwords before writing Auth', async () => {
	const { callableCreateStaffUser: create, callableUpdateStaffUser: update } =
		api;
	const badName = fc.integer({ min: 1, max: 30 }).map((n) => ' '.repeat(n));
	const short = fc.string({ minLength: 1, maxLength: 7 });
	await fc.assert(
		fc.asyncProperty(badName, short, async (displayName, password) => {
			for (const fields of [{ roles: [] }, { displayName }]) {
				await expect(
					create(request({ ...profile, ...fields }, admin)),
				).rejects.toMatchObject(invalid);
				await expect(
					update(request({ uid, ...fields }, admin)),
				).rejects.toMatchObject(invalid);
			}
			await expect(
				create(request({ ...profile, password }, admin)),
			).rejects.toMatchObject(invalid);
			await expect(
				update(request({ uid, newPassword: password }, admin)),
			).rejects.toMatchObject(invalid);
		}),
		{ seed: 20261213, numRuns: 14, examples: [['  ', 'short']] },
	);
	await fc.assert(
		fc.asyncProperty(
			fc.stringMatching(/^[a-z-]{0,32}$/),
			async (emailAddress) => {
				await expect(
					create(request({ ...profile, emailAddress }, admin)),
				).rejects.toMatchObject(invalid);
			},
		),
		{ seed: 20261213, numRuns: 12, examples: [[''], ['not-an-email']] },
	);
	expect(db.createUser).not.toHaveBeenCalled();
	expect(db.updateUser).not.toHaveBeenCalled();
	expect(db.setCustomUserClaims).not.toHaveBeenCalled();
});

it('normalizes staff roles identically on creation and role-only updates', async () => {
	const { callableCreateStaffUser: create, callableUpdateStaffUser: update } =
		api;
	const selection = fc.array(fc.constantFrom<StaffRole>('admin', 'checkin'), {
		minLength: 1,
		maxLength: 8,
	});
	const write = db.getDocRef('staff/' + uid).create;
	const name = fc.stringMatching(/^[A-Z][A-Z0-9]{0,15}$/);
	await fc.assert(
		fc.asyncProperty(name, selection, async (local, roles) => {
			vi.clearAllMocks();
			const email = local.toLowerCase() + '@example.com';
			const caller = roles.includes('admin') ? owner : admin;
			const expected = roles.includes('admin')
				? roles[0] === 'admin'
					? ['admin', 'checkin']
					: ['checkin', 'admin']
				: ['checkin'];
			const input = {
				...profile,
				emailAddress: '  ' + local + '@EXAMPLE.COM  ',
				roles,
			};
			expect(await create(request(input, caller))).toBe(uid);
			const { displayName, password } = profile;
			expect(db.createUser).toHaveBeenCalledWith(
				expect.objectContaining({
					email,
					displayName,
					password,
					disabled: false,
				}),
			);
			expect(write).toHaveBeenCalledWith(
				expect.objectContaining({
					uid,
					emailAddress: email,
					displayName,
					roles: expected,
					disabled: false,
				}),
			);
			expect(db.setCustomUserClaims).toHaveBeenCalledExactlyOnceWith(
				uid,
				{ roles: expected },
			);
			db.setCustomUserClaims.mockClear();
			await update(request({ uid, roles }, caller));
			expect(db.setCustomUserClaims).toHaveBeenCalledExactlyOnceWith(
				uid,
				{ roles: expected },
			);
			expect(db.updateUser).not.toHaveBeenCalled();
		}),
		{
			seed: 20261213,
			numRuns: 30,
			examples: [
				['STAFF', ['checkin']],
				['STAFF', ['admin']],
				['STAFF', ['checkin', 'admin']],
				['STAFF', ['admin', 'checkin']],
			],
		},
	);
});

it('reserves review grants for owners and preserves other claims on revocation', async () => {
	const { callableCreateStaffUser: create, callableUpdateStaffUser: update } =
		api;
	const grant: StaffRole[] = ['admin', 'registration-review'];
	const bad: StaffRole[] = ['checkin', 'registration-review'];
	const roles = [...grant, 'checkin'];
	await expect(
		create(request({ ...profile, roles: grant }, admin)),
	).rejects.toMatchObject(permission);
	await expect(
		update(request({ uid, roles: grant }, admin)),
	).rejects.toMatchObject(permission);
	await expect(
		create(request({ ...profile, roles: bad }, owner)),
	).rejects.toMatchObject(invalid);
	await expect(
		update(request({ uid, roles: bad }, owner)),
	).rejects.toMatchObject(invalid);
	await create(request({ ...profile, roles: grant }, owner));
	const claims = db.setCustomUserClaims;
	expect(claims).toHaveBeenLastCalledWith(uid, { roles });
	db.setUserClaims(uid, { ...admin, existingClaim: true });
	await update(request({ uid, roles: grant }, owner));
	expect(claims).toHaveBeenLastCalledWith(uid, {
		roles,
		existingClaim: true,
	});
	expect(db.getDocRef('staff/' + uid).update).toHaveBeenLastCalledWith(expect.objectContaining({ roles }));
	await update(request({ uid, roles: ['admin'] }, owner));
	expect(claims).toHaveBeenLastCalledWith(uid, {
		...admin,
		existingClaim: true,
	});
});

it('synchronizes profile edits without saving passwords to the staff document', async () => {
	const patch: UpdateStaffUser = {
		uid,
		displayName: 'New Name',
		newPassword: 'BrandNew123!',
		disabled: true,
	};
	await api.callableUpdateStaffUser(request(patch, admin));
	const fields = { displayName: 'New Name', disabled: true };
	expect(db.updateUser).toHaveBeenCalledWith(uid, {
		...fields,
		password: patch.newPassword,
	});
	const write = db.getDocRef('staff/' + uid).update;
	expect(write).toHaveBeenCalledWith(expect.objectContaining(fields));
	expect(write.mock.calls[0]?.[0]).not.toHaveProperty('password');
});

it('keeps a staff login when its profile write committed but the acknowledgement was lost', async () => {
	const path = 'staff/' + uid;
	db.getDocRef(path).create.mockImplementationOnce(async (account) => {
		db.setDocSnapshot(path, account);
		throw new Error('Lost acknowledgement');
	});
	await expect(api.callableCreateStaffUser(request(profile, admin))).resolves.toBe(uid);
	expect(db.deleteUser).not.toHaveBeenCalled();
});

it('never recreates a deleted staff entry from a late profile edit', async () => {
	const ref = db.getDocRef('staff/' + uid);
	let deleted = false;
	db.updateUser.mockImplementationOnce(async () => { deleted = true; });
	ref.set.mockImplementationOnce(async () => { deleted = false; });
	ref.update.mockImplementationOnce(async () => {
		if (deleted) throw new Error('Staff account has been removed');
	});
	await expect(api.callableUpdateStaffUser(request({ uid, displayName: 'Late Edit' }, admin)))
		.rejects.toMatchObject({ code: 'internal' });
	expect(deleted).toBe(true);
});

it('rolls back account creation when the staff write fails', async () => {
	db.getDocRef('staff/' + uid).create.mockRejectedValue(
		new Error('firestore failed'),
	);
	await expect(
		api.callableCreateStaffUser(request(profile, admin)),
	).rejects.toMatchObject({ code: 'internal' });
	expect(db.deleteUser).toHaveBeenCalledWith(uid);
});

it('removes both Auth and staff records for the selected account', async () => {
	await api.callableDeleteStaffUser(request(target, admin));
	expect(db.deleteUser).toHaveBeenCalledWith(uid);
	expect(db.getDocRef('staff/' + uid).delete).toHaveBeenCalledOnce();
});
