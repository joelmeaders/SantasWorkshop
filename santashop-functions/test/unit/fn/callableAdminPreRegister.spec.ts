import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistration } from '../../fixtures/factories';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createCheckInAdminMock,
	type CheckInAdminMock,
	deleteQrCodeMock,
	generateIdMock,
	generateQrCodeMock,
	loadCheckInAdminHandlers,
} from '../helpers/checkin-admin.unit-helper';
import { PROGRAM_YEAR } from '../../../src/utility/runtime-config';

vi.mock('../../../src/utility/registration-review-denylist-access', () => ({
	assertRegistrationReviewAllowed: vi.fn().mockResolvedValue(undefined),
}));

describe('callableAdminPreRegister handler', () => {
	let db: CheckInAdminMock;

	let register: Awaited<
		ReturnType<typeof loadCheckInAdminHandlers>
	>['callableAdminPreRegister'];
	const dateTime = new Date('2025-12-10T18:00:00Z');
	const staff = { roles: ['admin', 'checkin'] };
	const options = { seed: 20261213, numRuns: 12 };
	const request = (preferredLanguage?: 'en' | 'es') =>
		createCallableRequest(
			createRegistration({
				preferredLanguage,
				dateTimeSlot: { id: 'slot-1', dateTime },
			}),
			staff,
		);

	beforeEach(async () => {
		db = createCheckInAdminMock();
		generateQrCodeMock.mockResolvedValue(undefined);
		deleteQrCodeMock.mockResolvedValue(undefined);
		generateIdMock.mockReturnValue('ZXCV2345');
		db.setDocSnapshot('dateTimeSlots/slot-1', {
			dateTime: dateTime.toISOString(),
		});
		register = (await loadCheckInAdminHandlers(db))
			.callableAdminPreRegister;
	});
	it('checks staff access, account fields and child eligibility before creating an identity', async () => {
		const family = createRegistration();
		await expect(
			register(createCallableRequest(family)),
		).rejects.toMatchObject({ code: 'permission-denied' });
		const invalid = { code: 'invalid-argument' };
		const blank = createRegistration({ emailAddress: '' });
		await expect(
			register(createCallableRequest(blank, staff)),
		).rejects.toMatchObject(invalid);
		const child = family.children?.[0];
		if (!child) throw new Error('Missing child in registration fixture');
		const check = fc.asyncProperty(
			fc.integer({ min: 12, max: 25 }),
			async (age) => {
				const dateOfBirth = new Date(PROGRAM_YEAR - age, 11, 31);
				const registration = createRegistration({
					children: [{ ...child, dateOfBirth }],
				});
				await expect(
					register(createCallableRequest(registration, staff)),
				).rejects.toMatchObject(invalid);
				expect(db.createUser).not.toHaveBeenCalled();
			},
		);
		await fc.assert(check, { ...options, examples: [[12]] });
	});
	it('maps duplicate Auth emails and rolls back a missing schedule', async () => {
		db.createUser.mockRejectedValueOnce({
			code: 'auth/email-already-exists',
			message: 'Already registered',
		});
		await expect(register(request())).rejects.toMatchObject({
			code: 'already-exists',
		});
		db.createUser.mockResolvedValue({ uid: 'pre-reg-no-slot' });
		db.setDocSnapshot('dateTimeSlots/slot-1', {});
		await expect(register(request())).rejects.toMatchObject({
			code: 'not-found',
		});
		expect(db.deleteUser).toHaveBeenCalledExactlyOnceWith(
			'pre-reg-no-slot',
		);
	});
	it('preserves a committed family when the write acknowledgement is lost', async () => {
		const uid = 'saved-account';
		const qrCodeStoragePath = 'registrations/' + uid + '/test-asset.png';
		db.createUser.mockResolvedValue({ uid });
		db.runTransaction.mockRejectedValueOnce(new Error('Lost acknowledgement'));
		db.setDocSnapshot('registrations/' + uid, { uid, qrCodeStoragePath, qrcode: 'ZXCV2345' });
		await expect(register(request())).resolves.toBe(uid);
		expect(db.deleteUser).not.toHaveBeenCalled();
		expect(deleteQrCodeMock).not.toHaveBeenCalled();
	});

	it('keeps a changed registration intact if a write returns an uncertain result', async () => {
		const uid = 'another-attempt';
		db.createUser.mockResolvedValue({ uid });
		db.runTransaction.mockRejectedValueOnce(new Error('Lost acknowledgement'));
		db.setDocSnapshot('registrations/' + uid, { qrcode: 'NEWCODE1', qrCodeStoragePath: 'replaced.png' });
		await expect(register(request())).rejects.toMatchObject({ code: 'aborted' });
		expect(db.deleteUser).not.toHaveBeenCalled();
		expect(deleteQrCodeMock).not.toHaveBeenCalled();
	});

	it('never publishes an account or appointment before ticket storage succeeds', async () => {
		const uid = 'no-qr';
		db.createUser.mockResolvedValue({ uid });
		generateQrCodeMock.mockRejectedValueOnce(new Error('Upload interrupted'));
		await expect(register(request())).rejects.toMatchObject({ code: 'internal' });
		expect(db.getDocRef('tmp_registrationemails/generated-onsite-id').create).not.toHaveBeenCalled();
		expect(db.getDocRef('registrations/' + uid).create).not.toHaveBeenCalled();
		expect(db.batchCommit).not.toHaveBeenCalled();
		expect(db.deleteUser).toHaveBeenCalledWith(uid);
	});

	it('persists the selected language and queues the generated ticket for the created identity', async () => {
		const language = fc.constantFrom(
			'en' as const,
			'es' as const,
			undefined,
		);
		const check = fc.asyncProperty(
			fc.uuid(),
			language,
			async (uid, locale) => {
				vi.clearAllMocks();
				db.createUser.mockResolvedValue({ uid });
				expect(await register(request(locale))).toBe(uid);
				expect(db.createUser).toHaveBeenCalledOnce();
				expect(db.getDocRef('registrationsearchindex/' + uid).set).toHaveBeenCalledWith(
					expect.objectContaining({ customerId: uid, code: 'ZXCV2345' }), { merge: true },
				);
				expect(db.getDocRef('users/' + uid).create).toHaveBeenCalledWith(
					expect.objectContaining({
						preferredLanguage: locale ?? 'en',
					}),
				);
				const path = 'registrations/' + uid;
				expect(generateQrCodeMock).toHaveBeenCalledWith(
					path + '/test-asset.png',
					'ZXCV2345',
				);
				expect(db.getDocRef(path).create).toHaveBeenCalledWith(
					expect.objectContaining({
						qrCodeGeneratedOn: expect.any(Date),
						reminderEmailQueuedOn: expect.any(Date),
					}),
				);
				const queued = db.getDocRef(
					'tmp_registrationemails/generated-onsite-id',
				);
				expect(queued.create).toHaveBeenCalledWith(
					expect.objectContaining({
						registrationUid: uid,
						deliveryState: 'queued',
						appointmentDateTime: dateTime,
						email: 'buddy.elf@example.com',
					}),
				);
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				['one', 'en'],
				['two', 'es'],
				['three', undefined],
			],
		});
	});
	it('rolls back the created identity on persistence or QR failure', async () => {
		const check = fc.asyncProperty(
			fc.uuid(),
			fc.boolean(),
			async (uid, qrFailure) => {
				vi.clearAllMocks();
				db.createUser.mockResolvedValue({ uid });
				const failing = qrFailure ? generateQrCodeMock : db.runTransaction;
				failing.mockRejectedValueOnce(new Error('write failed'));
				await expect(register(request())).rejects.toMatchObject({
					code: 'internal',
				});
				expect(db.deleteUser).toHaveBeenCalledWith(uid);
				expect(deleteQrCodeMock).toHaveBeenCalledWith('registrations/' + uid + '/test-asset.png');
			},
		);
		await fc.assert(check, options);
	});
});
