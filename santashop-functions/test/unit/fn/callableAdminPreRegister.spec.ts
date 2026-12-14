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
		db.batchCommit.mockResolvedValue(undefined);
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
				expect(db.batchCreate).toHaveBeenCalledTimes(2);
				expect(db.batchSet).toHaveBeenCalledOnce();
				expect(db.batchCreate).toHaveBeenCalledWith(
					db.getDocRef('users/' + uid),
					expect.objectContaining({
						preferredLanguage: locale ?? 'en',
					}),
				);
				const path = 'registrations/' + uid;
				expect(generateQrCodeMock).toHaveBeenCalledWith(
					path + '/test-asset.png',
					'ZXCV2345',
				);
				expect(db.getDocRef(path).set).toHaveBeenCalledWith(
					expect.objectContaining({
						qrCodeGeneratedOn: expect.any(Date),
						reminderEmailQueuedOn: expect.any(Date),
					}),
					{ merge: true },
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
				const failing = qrFailure ? generateQrCodeMock : db.batchCommit;
				failing.mockRejectedValueOnce(new Error('write failed'));
				await expect(register(request())).rejects.toMatchObject({
					code: 'internal',
				});
				expect(db.deleteUser).toHaveBeenCalledWith(uid);
				if (qrFailure)
					expect(deleteQrCodeMock).toHaveBeenCalledWith(
						'registrations/' + uid + '/test-asset.png',
					);
			},
		);
		await fc.assert(check, options);
	});
});
