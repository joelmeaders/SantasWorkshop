import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createAccountAdminMock,
	loadAccountRegistrationHandlers,
} from '../helpers/account-registration.unit-helper';
import { PROGRAM_YEAR } from '../../../src/utility/runtime-config';

const contact = {
	firstName: 'Buddy',
	lastName: 'Elf',
	emailAddress: 'buddy.elf@example.com',
	zipCode: '80205',
};
const child = { id: 1, firstName: 'Noelle', lastName: 'Elf' };
const now = Date.UTC(PROGRAM_YEAR, 11, 1);
const original = {
	id: 'slot-old',
	dateTime: new Date(Date.UTC(PROGRAM_YEAR, 11, 10, 18)),
};
const settings = '_testConfig/publicParameters';
const options = { seed: 20261213, numRuns: 14 };
describe('registration appointments', () => {
	let db: ReturnType<typeof createAccountAdminMock>;
	let handlers: Awaited<ReturnType<typeof loadAccountRegistrationHandlers>>;
	beforeEach(async () => {
		vi.spyOn(Date, 'now').mockReturnValue(now);
		db = createAccountAdminMock();
		handlers = await loadAccountRegistrationHandlers(db);
	});
	afterEach(() => vi.restoreAllMocks());
	function seed(uid: string, age: number): void {
		vi.clearAllMocks();
		const path = 'registrations/' + uid;
		const dateOfBirth = new Date(PROGRAM_YEAR - age, 11, 31);
		db.setDocSnapshot(path, {
			uid,
			qrcode: 'ABCD2345',
			qrCodeStoragePath: path + '/test-asset.png',
			children: [
				{
					...child,
					dateOfBirth,
					toyType: age < 3 ? 'infants' : 'girls',
				},
			],
			dateTimeSlot: original,
		});
		db.setDocSnapshot('users/' + uid, contact);
		db.setDocSnapshot(settings, {
			registrationEnabled: true,
			admin: {
				preRegistrationEnabled: true,
				allowChangeRegistration: true,
			},
		});
		addSlot(original);
	}
	function addSlot(slot: typeof original): void {
		db.setDocSnapshot('dateTimeSlots/' + slot.id, {
			...slot,
			programYear: PROGRAM_YEAR,
			maxSlots: 10,
			enabled: true,
		});
	}
	async function runAndReplay(
		uid: string,
		mutationId: string,
		operation: 'completeRegistration' | 'changeRegistrationDateTime',
		perform: () => Promise<boolean>,
	): Promise<void> {
		const { transactionSet: set, transactionCreate: create } = db;
		const path = 'registrations/' + uid + '/mutationReceipts/' + mutationId;
		db.setDocSnapshot(path, {}, false);
		set.mockClear();
		create.mockClear();
		expect(await perform()).toBe(true);
		expect(create).toHaveBeenCalledTimes(2);
		const receipt = create.mock.calls.find(
			([ref]) => ref.path === path,
		)?.[1];
		expect(receipt).toMatchObject({ operation, result: true });
		db.setDocSnapshot(path, receipt);
		const writes = set.mock.calls.length;
		expect(await perform()).toBe(true);
		expect(set).toHaveBeenCalledTimes(writes);
		expect(create).toHaveBeenCalledTimes(2);
		expect(db.transactionUpdate).not.toHaveBeenCalled();
	}
	it('queues one email per submission or change and replays receipts without touching capacity', async () => {
		const check = fc.asyncProperty(
			fc.uuid(),
			fc.integer({ min: 0, max: 11 }),
			fc.integer({ min: 11, max: 24 }),
			async (uid, age, day) => {
				seed(uid, age);
				const path = 'registrations/' + uid;
				const target = {
					id: 'slot-' + day,
					dateTime: new Date(Date.UTC(PROGRAM_YEAR, 11, day, 18)),
				};
				addSlot(target);
				const {
					transactionSet: set,
					transactionCreate: create,
					getDocRef: doc,
				} = db;
				const email = {
					registrationUid: uid,
					code: 'ABCD2345',
					qrCodeStoragePath: path + '/test-asset.png',
					email: contact.emailAddress,
				};
				const submitId = 'submit-0001',
					changeId = 'change-slot-0001';
				const queued = doc('tmp_registrationemails/generated-id');
				const submit = createCallableRequest(
					{ mutationId: submitId },
					{ uid },
				);
				await runAndReplay(uid, submitId, 'completeRegistration', () =>
					handlers.completeRegistration(submit),
				);
				expect(create).toHaveBeenCalledWith(
					queued,
					expect.objectContaining({
						...email,
						appointmentSlotId: original.id,
						queueSource: 'registration-completion',
					}),
				);
				expect(set).toHaveBeenCalledTimes(2);
				expect(set).toHaveBeenCalledWith(
					doc('registrationsearchindex/' + uid),
					expect.objectContaining({ code: email.code }),
					{ merge: true },
				);
				const saved = set.mock.calls.find(
					([ref]) => ref.path === path,
				)?.[1];
				expect(saved).toMatchObject({
					...contact,
					dateTimeSlot: original,
					registrationSubmittedOn: expect.any(Date),
				});
				const previousDateTimeSlot = {
					id: original.id,
					dateTime: original.dateTime.toISOString(),
				};
				db.setDocSnapshot(path, {
					...saved,
					reminderEmailSentOn: new Date(),
					dateTimeSlot: previousDateTimeSlot,
				});
				const change = createCallableRequest(
					{ mutationId: changeId, slotId: target.id },
					{ uid },
				);
				await runAndReplay(
					uid,
					changeId,
					'changeRegistrationDateTime',
					() => handlers.changeRegistrationDateTime(change),
				);
				expect(create).toHaveBeenCalledWith(
					queued,
					expect.objectContaining({
						...email,
						appointmentSlotId: target.id,
						queueSource: 'date-time-change',
					}),
				);
				expect(set).toHaveBeenCalledExactlyOnceWith(
					doc(path),
					expect.objectContaining({
						includedInCounts: false,
						reminderEmailSentOn: false,
						reminderEmailFailedOn: false,
						previousDateTimeSlot,
						dateTimeSlot: target,
					}),
					{ merge: true },
				);
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				['user-3', 5, 11],
				['user-5', 0, 12],
			],
		});
	});
	it('rejects ineligible children and attempts to act for another shopper without writing', async () => {
		const check = fc.asyncProperty(
			fc.uuid(),
			fc.integer({ min: 12, max: 25 }),
			async (uid, age) => {
				seed(uid, age);
				const mutationId = 'submit-0001';
				const receipt =
					'registrations/' + uid + '/mutationReceipts/' + mutationId;
				db.setDocSnapshot(receipt, {}, false);
				const invalid = { code: 'invalid-argument' };
				const {
					completeRegistration: submit,
					changeRegistrationDateTime: change,
				} = handlers;
				const own = createCallableRequest({ mutationId }, { uid });
				const other = createCallableRequest(
					{ mutationId, uid: 'other' },
					{ uid },
				);
				const foreign = {
					mutationId,
					slotId: 'slot-new',
					registrationUid: 'other',
				};
				await expect(submit(own)).rejects.toMatchObject(invalid);
				await expect(submit(other)).rejects.toMatchObject(invalid);
				await expect(
					change(createCallableRequest(foreign, { uid })),
				).rejects.toMatchObject({ code: 'permission-denied' });
				expect(db.transactionSet).not.toHaveBeenCalled();
				expect(db.transactionCreate).not.toHaveBeenCalled();
			},
		);
		await fc.assert(check, { ...options, examples: [['user-3', 12]] });
	});
	it('requires open changes even for the same slot, then writes just a receipt', async () => {
		const uid = 'user-5',
			mutationId = 'change-slot-0001';
		const path = 'registrations/' + uid;
		db.setDocSnapshot(path, {
			uid,
			registrationSubmittedOn: new Date(now),
			qrCodeStoragePath: path + '/qr.png',
			dateTimeSlot: original,
		});
		const request = createCallableRequest(
			{ mutationId, slotId: original.id },
			{ uid },
		);
		const change = handlers.changeRegistrationDateTime;
		db.setDocSnapshot(path + '/mutationReceipts/' + mutationId, {}, false);
		db.setDocSnapshot(settings, {
			admin: { allowChangeRegistration: false },
		});
		await expect(change(request)).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		db.setDocSnapshot(settings, {
			admin: { allowChangeRegistration: true },
		});
		expect(await change(request)).toBe(true);
		expect(db.transactionSet).not.toHaveBeenCalled();
		expect(db.transactionCreate).toHaveBeenCalledExactlyOnceWith(
			db.getDocRef(path + '/mutationReceipts/' + mutationId),
			expect.objectContaining({
				operation: 'changeRegistrationDateTime',
				result: true,
			}),
		);
	});
});
