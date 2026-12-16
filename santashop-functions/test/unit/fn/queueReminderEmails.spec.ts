import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';

describe('queueReminderEmails', () => {
	let adminMock: ReturnType<typeof createBackgroundAdminMock>;

	beforeEach(() => {
		adminMock = createBackgroundAdminMock();
		adminMock.setCollectionDocs('tmp_registrationemails', []);
		vi.resetModules();
		vi.doMock('firebase-admin', () => adminMock.module);
	});

	const loadQueue = async () =>
		(await import('../../../src/fn/queueReminderEmails')).default;
	const eligible = (uid = 'customer-1') => ({
		uid,
		programYear: 2025,
		qrcode: 'ABCD1234',
		qrCodeStoragePath: `registrations/${uid}/code.png`,
		qrCodeGeneratedOn: new Date('2025-12-01T00:00:00.000Z'),
		registrationSubmittedOn: new Date('2025-12-01T00:00:00.000Z'),
		emailAddress: 'buddy@example.com',
		firstName: 'Buddy',
		dateTimeSlot: {
			id: 'slot-1',
			dateTime: { toDate: () => new Date('2025-12-10T18:00:00.000Z') },
		},
	});

	it('queues only eligible registrations and marks their queue state atomically', async () => {
		const queue = await loadQueue();
		const current = eligible();
		adminMock.setCollectionDocs('registrations', [
			{ id: 'customer-1', data: current },
			{
				id: 'already-sent',
				data: {
					...eligible('already-sent'),
					eventReminderSentOn: new Date(),
				},
			},
			{
				id: 'missing-qr',
				data: { ...eligible('missing-qr'), qrCodeGeneratedOn: false },
			},
		]);
		adminMock.setDocSnapshot('registrations/customer-1', current);

		await expect(queue(2025)).resolves.toEqual({ success: 1, failed: 0 });
		expect(
			adminMock.getDocRef('tmp_registrationemails/generated-0').create,
		).toHaveBeenCalledWith(
			expect.objectContaining({
				registrationUid: 'customer-1',
				code: 'ABCD1234',
				appointmentSlotId: 'slot-1',
				queueSource: 'scheduled-reminder',
				deliveryState: 'queued',
			}),
		);
		expect(
			adminMock.getDocRef('registrations/customer-1').set,
		).toHaveBeenCalledWith(
			expect.objectContaining({
				eventReminderQueuedOn: expect.any(Date),
			}),
			{ merge: true },
		);
	});

	it('does not overwrite a registration that became ineligible during the transaction', async () => {
		const queue = await loadQueue();
		adminMock.setCollectionDocs('registrations', [
			{ id: 'customer-1', data: eligible() },
		]);
		adminMock.setDocSnapshot('registrations/customer-1', {
			...eligible(),
			eventReminderSentOn: new Date(),
		});

		await expect(queue(2025)).resolves.toEqual({ success: 0, failed: 0 });
		expect(
			adminMock.getDocRef('tmp_registrationemails/generated-0').create,
		).not.toHaveBeenCalled();
	});

	it('builds the queued payload from the registration read inside the transaction', async () => {
		const queue = await loadQueue();
		adminMock.setCollectionDocs('registrations', [
			{ id: 'customer-1', data: eligible() },
		]);
		adminMock.setDocSnapshot('registrations/customer-1', {
			...eligible(),
			qrcode: 'FRESH123',
			emailAddress: 'fresh@example.com',
			firstName: 'Fresh',
			dateTimeSlot: {
				id: 'slot-2',
				dateTime: {
					toDate: () => new Date('2025-12-11T19:00:00.000Z'),
				},
			},
		});

		await expect(queue(2025)).resolves.toEqual({ success: 1, failed: 0 });
		expect(
			adminMock.getDocRef('tmp_registrationemails/generated-0').create,
		).toHaveBeenCalledWith(
			expect.objectContaining({
				code: 'FRESH123',
				email: 'fresh@example.com',
				name: 'Fresh',
				appointmentSlotId: 'slot-2',
			}),
		);
	});

	it('records a per-registration failure when queue persistence fails', async () => {
		const queue = await loadQueue();
		const current = eligible();
		adminMock.setCollectionDocs('registrations', [
			{ id: 'customer-1', data: current },
		]);
		adminMock.setDocSnapshot('registrations/customer-1', current);
		adminMock.runTransaction.mockRejectedValueOnce(
			new Error('write failed'),
		);
		adminMock
			.getDocRef('registrations/customer-1')
			.set.mockResolvedValue(undefined);

		await expect(queue(2025)).resolves.toEqual({ success: 0, failed: 1 });
		expect(
			adminMock.getDocRef('registrations/customer-1').set,
		).toHaveBeenCalledWith(
			{ eventReminderFailedOn: expect.any(Date) },
			{ merge: true },
		);
	});

	it.each([
		{ programYear: 2026 },
		{ uid: 'reassigned' },
	])('leaves a replaced registration alone after the preview with %o', async (change) => {
		const queue = await loadQueue();
		adminMock.setCollectionDocs('registrations', [{ id: 'customer-1', data: eligible() }]);
		adminMock.setDocSnapshot('registrations/customer-1', { ...eligible(), ...change });
		await expect(queue(2025)).resolves.toEqual({ success: 0, failed: 0 });
		expect(adminMock.getDocRef('tmp_registrationemails/generated-0').create).not.toHaveBeenCalled();
		expect(adminMock.getDocRef('registrations/customer-1').set).not.toHaveBeenCalled();
	});

	it('cannot redirect a reminder to another document through a stale stored uid', async () => {
		const queue = await loadQueue();
		adminMock.setCollectionDocs('registrations', [{ id: 'customer-1', data: eligible('other') }]);
		adminMock.setDocSnapshot('registrations/other', eligible('other'));
		const result = await queue(2025);
		expect(result.success).toBe(0);
		expect(adminMock.getDocRef('tmp_registrationemails/generated-0').create).not.toHaveBeenCalled();
		expect(adminMock.getDocRef('registrations/other').set).not.toHaveBeenCalled();
	});

	it('does not record a failed attempt against a new season', async () => {
		const queue = await loadQueue();
		adminMock.setCollectionDocs('registrations', [{ id: 'customer-1', data: eligible() }]);
		adminMock.runTransaction.mockRejectedValueOnce(new Error('temporary interruption'));
		adminMock.setDocSnapshot('registrations/customer-1', { ...eligible(), programYear: 2026 });
		await expect(queue(2025)).resolves.toEqual({ success: 0, failed: 1 });
		expect(adminMock.getDocRef('registrations/customer-1').set).not.toHaveBeenCalled();
	});
});
