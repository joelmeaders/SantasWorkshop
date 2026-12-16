import * as fc from 'fast-check';
import { it, expect } from 'vitest';
import { createRegistration } from '../../fixtures/factories';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createCheckInAdminMock,
	loadCheckInAdminHandlers,
} from '../helpers/checkin-admin.unit-helper';

it('queues the current appointment for the shopper or an administrator only when the ticket is ready', async () => {
	const db = createCheckInAdminMock();
	const { callableResendRegistrationEmail: resend } =
		await loadCheckInAdminHandlers(db);
	const queued = db.getDocRef(
		'tmp_registrationemails/generated-onsite-id',
	).create;
	const dateTime = { toDate: () => new Date('2025-12-10T18:00:00Z') };
	const check = fc.asyncProperty(
		fc.uuid(),
		fc.uuid(),
		fc.boolean(),
		async (customerId, id, admin) => {
			const path = 'registrations/' + customerId;
			const registration = db.getDocRef(path);
			queued.mockClear();
			registration.set.mockClear();
			registration.get.mockResolvedValue({
				exists: false,
				data: () => undefined,
			});
			const submit = (uid = customerId, roles: string[] = []) =>
				resend(createCallableRequest({ customerId }, { uid, roles }));
			await expect(submit()).rejects.toMatchObject({ code: 'not-found' });
			const ready = {
				...createRegistration({ uid: customerId }),
				qrCodeStoragePath: path + '/ticket.png',
				qrCodeGeneratedOn: new Date(),
				reminderEmailSentOn: new Date(),
				dateTimeSlot: { id, dateTime },
			};
			for (const change of [
				{ children: [] },
				{ qrCodeStoragePath: '' },
				{ qrCodeGeneratedOn: false },
				{ qrCodeGenerationFailedOn: new Date() },
				{ dateTimeSlot: { id } },
			]) {
				db.setDocSnapshot(path, { ...ready, ...change });
				await expect(submit()).rejects.toMatchObject({
					code: 'failed-precondition',
					...('children' in change ? { message: '-10' } : {}),
				});
			}
			db.setDocSnapshot(path, ready);
			await expect(submit('intruder')).rejects.toMatchObject({
				code: 'permission-denied',
			});
			expect(queued).not.toHaveBeenCalled();
			expect(registration.set).not.toHaveBeenCalled();
			expect(await (admin ? submit('staff', ['admin']) : submit())).toBe(
				true,
			);
			expect(queued).toHaveBeenCalledExactlyOnceWith(
				expect.objectContaining({
					registrationUid: customerId,
					code: ready.qrcode,
					email: ready.emailAddress,
					formattedDateTime: 'Wednesday, December 10 at 11:00 AM',
					appointmentDateTime: dateTime,
					appointmentSlotId: id,
					deliveryState: 'queued',
				}),
			);
			expect(registration.set).toHaveBeenCalledWith(
				expect.objectContaining({
					reminderEmailQueuedOn: expect.any(Date),
					reminderEmailFailedOn: false,
					reminderEmailSentOn: false,
				}),
				{ merge: true },
			);
		},
	);
	await fc.assert(check, {
		seed: 20261213,
		numRuns: 10,
		examples: [
			['test-user-123', 'slot-1', false],
			['customer', 'other', true],
		],
	});
});

it('rejects a malformed recovery identifier before looking up or replacing a job', async () => {
	const db = createCheckInAdminMock();
	const { callableResendRegistrationEmail: resend } = await loadCheckInAdminHandlers(db);
	for (const invalid of [null, false, true, 0, 12, ['job'], {}, '', 'a/b', 'x'.repeat(129)]) {
		const data = { recoverQueueId: invalid as unknown as string };
		await expect(resend(createCallableRequest(data, { uid: 'staff', roles: ['admin'] })))
			.rejects.toMatchObject({ code: 'invalid-argument', message: 'Email queue ID is invalid.' });
	}
	expect(db.getDocRef('tmp_registrationemails/generated-onsite-id').create).not.toHaveBeenCalled();
});
