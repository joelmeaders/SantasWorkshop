import { beforeEach, describe, expect, it } from 'vitest';
import callableAdminPreRegister from '../../src/fn/callableAdminPreRegister';
import { COLLECTION_SCHEMA } from '@santashop/models';
import { createRegistration } from '../fixtures/factories';
import {
	clearEmulatorData,
	createTimestamp,
	getAdminApp,
	getAuth,
	getDocument,
	getFirestore,
	setDocument,
} from '../helpers/admin-emulator';
import { createCallableRequest } from '../helpers/callable-context';

describe.sequential('callableAdminPreRegister integration', () => {
	const emailAddress = 'pre.reg@example.com';
	const time = '2025-12-10T18:00:00.000Z';
	const register = (reviewed = time): Promise<string> => callableAdminPreRegister(
		createCallableRequest(
			createRegistration({ emailAddress, dateTimeSlot: { id: 'slot-1', dateTime: new Date(reviewed) } }),
			{ roles: ['admin', 'checkin'], uid: 'admin-user' },
		),
	);

	beforeEach(async () => {
		await clearEmulatorData();
		await setDocument(COLLECTION_SCHEMA.dateTimeSlots, 'slot-1', {
			dateTime: createTimestamp(time), programYear: 2025, maxSlots: 350, enabled: true,
		});
	});

	it('returns with a readable ticket and one confirmation for the same appointment', async () => {
		const uid = await register();
		const document = (collection: string) => getDocument<Record<string, unknown>>(collection, uid);
		const registration = await document(COLLECTION_SCHEMA.registrations);
		expect(registration).toMatchObject({
			dateTimeSlot: { id: 'slot-1', dateTime: createTimestamp(time) },
			qrCodeGeneratedOn: expect.anything(), reminderEmailQueuedOn: expect.anything(),
		});
		const path = String(registration?.['qrCodeStoragePath']);
		const file = getAdminApp().storage().bucket().file(path);
		const [image] = await file.download();
		expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
		const [metadata] = await file.getMetadata();
		expect(metadata.metadata?.['firebaseStorageDownloadTokens']).toEqual(expect.any(String));
		expect((await getAuth().getUser(uid)).email).toBe(emailAddress);
		expect(await document(COLLECTION_SCHEMA.users)).toMatchObject({ emailAddress });
		expect(await document(COLLECTION_SCHEMA.registrationSearchIndex)).toMatchObject({
			emailAddress, customerId: uid, code: registration?.['qrcode'],
		});
		const queuedEmails = await getFirestore().collection(COLLECTION_SCHEMA.tmpRegistrationEmails)
			.where('registrationUid', '==', uid).get();
		expect(queuedEmails.size).toBe(1);
		expect(queuedEmails.docs[0]?.data()).toMatchObject({
			email: emailAddress, queueSource: 'admin-preregistration',
			qrCodeStoragePath: path, appointmentSlotId: 'slot-1', appointmentDateTime: createTimestamp(time),
			deliveryState: expect.stringMatching(/queued|sending|sent/),
		});
	});

	it('leaves no account, file or mail when the reviewed appointment moved and allows a corrected retry', async () => {
		await expect(register('2025-12-10T19:00:00Z')).rejects.toMatchObject({
			code: 'failed-precondition', details: { reason: 'appointment-review-required' },
		});
		await expect(getAuth().getUserByEmail(emailAddress)).rejects.toMatchObject({ code: 'auth/user-not-found' });
		for (const collection of [COLLECTION_SCHEMA.users, COLLECTION_SCHEMA.registrations,
			COLLECTION_SCHEMA.registrationSearchIndex, COLLECTION_SCHEMA.tmpRegistrationEmails]) {
			expect((await getFirestore().collection(collection).get()).empty).toBe(true);
		}
		const [files] = await getAdminApp().storage().bucket().getFiles({ prefix: 'registrations/' });
		expect(files).toHaveLength(0);
		await expect(register()).resolves.toBeTruthy();
	});
});
