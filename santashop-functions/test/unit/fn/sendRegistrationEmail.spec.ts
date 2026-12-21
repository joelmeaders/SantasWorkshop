import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';
import {
	loadTriggerScheduledHandlers,
	sesSendMock as ses,
	type TriggerScheduledAdminMock,
} from '../helpers/trigger-scheduled.unit-helper';

describe('sendRegistrationEmail handler', () => {
	let db: TriggerScheduledAdminMock;
	const queuePath = 'tmp_registrationemails/user-1';
	type DocumentMock = ReturnType<TriggerScheduledAdminMock['getDocRef']>;
	let queue: DocumentMock;
	let registration: DocumentMock;
	const activeRegistration = (
		uid: string,
		code: string,
		firstName: string,
		emailAddress: string,
		overrides: Record<string, unknown> = {},
	): Record<string, unknown> => ({
		uid,
		registrationSubmittedOn: new Date('2025-12-01T00:00:00.000Z'),
		qrcode: code,
		qrCodeStoragePath: `registrations/${uid}/test-asset.png`,
		firstName,
		emailAddress,
		dateTimeSlot: { id: 'slot-1' },
		...overrides,
	});

	let send: Awaited<
		ReturnType<typeof loadTriggerScheduledHandlers>
	>['sendNewRegistrationEmails'];
	beforeEach(async () => {
		db = createBackgroundAdminMock();
		queue = db.getDocRef(queuePath);
		registration = db.getDocRef('registrations/user-1');
		db.setDocSnapshot('emailTemplates/confirmation', {
			key: 'confirmation',
			awsTemplateName: 'confirmation-published',
			publishedRevisionId: 'revision-1',
			fieldMappings: [],
		});
		db.setDocSnapshot('emailTemplates/confirmation/revisions/revision-1', {
			fieldMappings: [],
		});
		({ sendNewRegistrationEmails: send } =
			await loadTriggerScheduledHandlers(db));
		db.setDocSnapshot('registrations/user-1', buddy());
		db.setDocSnapshot(queuePath, queued);
		ses.mockResolvedValue({
			$metadata: { httpStatusCode: 200 },
		});
	});
	const buddy = (
		overrides: Record<string, unknown> = {},
	): Record<string, unknown> =>
		activeRegistration(
			'user-1',
			'ABCD2345',
			'Buddy',
			'buddy.elf@example.com',
			overrides,
		);
	const confirmation = {
		code: 'ABCD2345',
		qrCodeStoragePath: 'registrations/user-1/test-asset.png',
		name: 'Buddy',
		email: 'buddy.elf@example.com',
		formattedDateTime: 'Wednesday, December 10, 6:00 PM',
		templateKey: 'confirmation',
	};
	const queued = { ...confirmation, deliveryState: 'queued' };
	const gone = Object.assign(new Error('Queue no longer exists'), {
		code: 5,
	});
	const snapshot = (
		data: Record<string, unknown> = queued,
		id = 'user-1',
	): Parameters<typeof send>[0] =>
		({ id, data: () => data }) as unknown as Parameters<typeof send>[0];
	const sent = {
		deliveryState: 'sent',
		deliveryCompletedOn: expect.any(Date),
	};
	const expectReceipt = (): void => {
		expect(registration.set).toHaveBeenCalledWith(
			expect.objectContaining({
				reminderEmailSentOn: expect.any(Date),
				reminderEmailFailedOn: false,
			}),
			{ merge: true },
		);
	};

	it('never sends or recreates a queue deleted before the initial read or claim', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.integer({ min: 1, max: 4 }),
				async (beforeClaim, repeats) => {
					const event = snapshot();
					if (beforeClaim)
						queue.get.mockResolvedValueOnce({
							exists: true,
							data: () => queued,
						});
					queue.get.mockResolvedValue({
						exists: false,
						data: () => undefined,
					});
					for (let i = 0; i < repeats; i++)
						await expect(send(event)).resolves.toBeUndefined();
					expect(ses).not.toHaveBeenCalled();
					expect(queue.set).not.toHaveBeenCalled();
					expect(queue.update).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261213,
				numRuns: 8,
				examples: [
					[false, 1],
					[true, 1],
				],
			},
		);
	});

	it('stops before SES if the claimed queue disappears during preparation', async () => {
		queue.update
			.mockResolvedValueOnce(undefined)
			.mockImplementationOnce(async () => {
				db.setDocSnapshot(queuePath, {}, false);
				throw gone;
			});
		await expect(send(snapshot())).resolves.toBeUndefined();
		expect(ses).not.toHaveBeenCalled();
		expect(queue.set).not.toHaveBeenCalled();
		expect(queue.update).toHaveBeenCalledTimes(2);
		expect(registration.set).not.toHaveBeenCalled();
	});

	it('records an accepted send once even when its queue is deleted before the receipt', async () => {
		ses.mockImplementationOnce(async () => {
			db.setDocSnapshot(queuePath, {}, false);
			queue.update.mockRejectedValue(gone);
			return { MessageId: 'accepted-before-deletion' };
		});
		await expect(send(snapshot())).resolves.toBeUndefined();
		await expect(send(snapshot())).resolves.toBeUndefined();
		expect(ses).toHaveBeenCalledOnce();
		expect(queue.set).not.toHaveBeenCalled();
		expectReceipt();
	});

	it('records a permanent profile-read failure as a terminal job', async () => {
		const error = Object.assign(new Error('Profile read failed'), {
			code: 5,
		});
		db.getDocRef('users/user-1').get.mockRejectedValueOnce(error);
		await expect(send(snapshot())).resolves.toBeUndefined();
		expect(ses).not.toHaveBeenCalled();
		expect(queue.update).toHaveBeenCalledWith(
			expect.objectContaining({ deliveryState: 'failed' }),
		);
	});

	it('preserves a provider error whether or not the queue still exists', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.string(),
				async (deleted, message) => {
					vi.clearAllMocks();
					const failure = new Error(message);
					db.setDocSnapshot(queuePath, confirmation);
					queue.update.mockResolvedValue(undefined);
					ses.mockImplementationOnce(async () => {
						if (deleted) queue.update.mockRejectedValue(gone);
						throw failure;
					});
					await expect(send(snapshot(confirmation))).rejects.toBe(
						failure,
					);
					expect(queue.set).not.toHaveBeenCalled();
					if (!deleted)
						expect(registration.set).toHaveBeenCalledWith(
							expect.objectContaining({
								reminderEmailFailedOn: expect.any(Date),
							}),
							{ merge: true },
						);
				},
			),
			{
				seed: 20261213,
				numRuns: 10,
				examples: [
					[true, 'SES unavailable'],
					[false, 'SES failure'],
				],
			},
		);
	});

	it('routes legacy and immutable queue documents to the registration owner', async () => {
		const queuedOn = new Date('2025-12-01T01:00Z');
		await fc.assert(
			fc.asyncProperty(fc.option(fc.uuid()), async (requestId) => {
				vi.clearAllMocks();
				const id = requestId ?? 'user-1';
				const path = 'tmp_registrationemails/' + id;
				const data = requestId
					? {
							...queued,
							registrationUid: 'user-1',
							appointmentSlotId: 'slot-1',
							deliveryRequestedOn: queuedOn,
						}
					: confirmation;
				db.setDocSnapshot(path, data);
				db.setDocSnapshot(
					'registrations/user-1',
					buddy(requestId ? { reminderEmailQueuedOn: queuedOn } : {}),
				);
				await send(snapshot(data, id));
				expect(ses).toHaveBeenCalledOnce();
				expect(db.getDocRef(path).update).toHaveBeenCalledWith(
					expect.objectContaining({
						...sent,
						deliveryProviderMessageId: false,
					}),
				);
				expectReceipt();
			}),
			{
				seed: 20261213,
				numRuns: 10,
				examples: [[null], ['email-request-1']],
			},
		);
	});

	it('supersedes stale appointments, confirmation codes and recipients without sending', async () => {
		const queuedOn = new Date('2025-12-01T01:00:00Z');
		const stale = fc.constantFrom(
			'newer appointment',
			'confirmation code',
			'email address',
		);
		await fc.assert(
			fc.asyncProperty(
				stale,
				fc.integer({ min: 1, max: 9999999 }),
				async (reason, n) => {
					const legacy = reason === 'confirmation code';
					const id = legacy ? 'user-1' : 'request-' + n;
					const path = 'tmp_registrationemails/' + id;
					const queued = {
						...confirmation,
						code: legacy
							? 'X' + String(n).padStart(7, '0')
							: confirmation.code,
						email:
							reason === 'email address'
								? n + '@example.com'
								: confirmation.email,
						...(legacy
							? {}
							: {
									registrationUid: 'user-1',
									deliveryState: 'queued',
									appointmentSlotId:
										reason === 'newer appointment'
											? 'old-' + n
											: 'slot-1',
								}),
						...(reason === 'email address'
							? { deliveryRequestedOn: queuedOn }
							: {}),
					};
					db.setDocSnapshot(path, queued);
					db.setDocSnapshot(
						'registrations/user-1',
						buddy({ reminderEmailQueuedOn: queuedOn }),
					);
					const update = db.getDocRef(path).update;
					update.mockClear();
					await send(snapshot(queued, id));
					expect(ses).not.toHaveBeenCalled();
					expect(update).toHaveBeenCalledWith(
						expect.objectContaining({
							deliveryState: 'superseded',
							deliveryRequiresReviewReason:
								expect.stringContaining(reason),
						}),
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 15,
				examples: [
					['confirmation code', 1],
					['newer appointment', 2],
					['email address', 3],
				],
			},
		);
	});
	it('sends a cancellation from its own queue without changing registration status', async () => {
		const id = 'cancellation-request-1';
		const cancellationLogId = 'cancellation-1';
		const data = {
			name: confirmation.name,
			email: confirmation.email,
			formattedDateTime: confirmation.formattedDateTime,
			deliveryState: 'queued',
			registrationUid: 'user-1',
			cancellationLogId,
			code: 'NEWC1234',
			queueSource: 'registration-cancellation',
		};
		db.setDocSnapshot('tmp_registrationemails/' + id, data);
		db.setDocSnapshot('registrations/user-1', {
			cancelledOn: new Date('2025-12-02'),
			cancellationLogId,
			qrcode: data.code,
			firstName: data.name,
			emailAddress: data.email,
		});
		await send(snapshot(data, id));
		expect(ses).toHaveBeenCalledOnce();
		expect(ses.mock.calls[0]![0].input.Message.Subject.Data).toContain(
			'cancelled',
		);
		expect(registration.set).not.toHaveBeenCalled();
	});

	it('does not send when another worker claims the queue first', async () => {
		queue.get
			.mockResolvedValueOnce({ exists: true, data: () => queued })
			.mockResolvedValueOnce({
				exists: true,
				data: () => ({ ...queued, deliveryState: 'sending' }),
			});
		await send(snapshot());
		expect(ses).not.toHaveBeenCalled();
	});

	it('does not resend a registration already marked as sent', async () => {
		db.setDocSnapshot(queuePath, confirmation);
		db.setDocSnapshot(
			'registrations/user-1',
			buddy({ reminderEmailSentOn: new Date('2025-12-01') }),
		);
		await send(snapshot(confirmation));
		expect(ses).not.toHaveBeenCalled();
	});

	it('holds stale claims and retries of the claiming event for review without another send', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.integer({ min: 16, max: 1440 }),
				async (replay, minutes) => {
					const eventId = 'event-' + minutes;
					const document = {
						...confirmation,
						deliveryState: 'sending',
						deliveryAttemptedOn: new Date(
							Date.now() - (replay ? 0 : minutes * 60000),
						),
						...(replay ? { deliveryAttemptEventId: eventId } : {}),
					};
					queue.update.mockClear();
					db.setDocSnapshot(queuePath, document);
					await send(
						snapshot(document),
						replay ? { eventId } : undefined,
					);
					expect(ses).not.toHaveBeenCalled();
					expect(queue.update).toHaveBeenCalledWith(
						expect.objectContaining({
							deliveryRequiresReviewOn: expect.any(Date),
							...(replay
								? {
										deliveryRequiresReviewReason:
											expect.stringContaining(
												'automatic resend was skipped',
											),
									}
								: {}),
						}),
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 18,
				examples: [
					[false, 16],
					[true, 16],
				],
			},
		);
	});

	it('preserves the accepted and sent markers when registration persistence fails', async () => {
		ses.mockResolvedValueOnce({
			MessageId: 'msg-123',
			$metadata: { httpStatusCode: 200 },
		});
		registration.set.mockImplementationOnce(() => {
			throw new Error('registration write failed');
		});
		await expect(send(snapshot())).rejects.toThrow(
			'registration write failed',
		);
		expect(queue.update).toHaveBeenCalledWith(
			expect.objectContaining({
				deliveryState: 'accepted',
				deliveryProviderMessageId: 'msg-123',
			}),
		);
		expect(queue.update).toHaveBeenCalledWith(
			expect.objectContaining(sent),
		);
		expect(ses).toHaveBeenCalledOnce();
	});

	it('retries a lost receipt write after acceptance without calling SES again', async () => {
		ses.mockImplementationOnce(async () => {
			queue.update.mockRejectedValueOnce(new Error('Receipt acknowledgement lost'));
			return { MessageId: 'accepted-once' };
		});

		await send(snapshot());

		expect(ses).toHaveBeenCalledOnce();
		expect(queue.update).toHaveBeenLastCalledWith(expect.objectContaining({
			deliveryState: 'sent',
			deliveryProviderMessageId: 'accepted-once',
		}));
		expectReceipt();
	});

	it('repairs accepted receipts without resending even after queue deletion or a stale trigger', async () => {
		const states = fc.constantFrom('queued', 'sending', 'accepted', 'sent');
		await fc.assert(
			fc.asyncProperty(
				fc.uuid(),
				states,
				fc.boolean(),
				async (messageId, deliveryState, deleted) => {
					vi.clearAllMocks();
					const accepted = {
						...confirmation,
						deliveryState: 'accepted',
						deliveryProviderAcceptedOn: new Date(
							'2025-12-10T18:15Z',
						),
						deliveryProviderMessageId: messageId,
					};
					db.setDocSnapshot(queuePath, accepted);
					if (deleted) queue.update.mockRejectedValue(gone);
					else queue.update.mockResolvedValue(undefined);
					await expect(
						send(snapshot({ ...confirmation, deliveryState })),
					).resolves.toBeUndefined();
					expect(ses).not.toHaveBeenCalled();
					expect(queue.set).not.toHaveBeenCalled();
					if (!deleted)
						expect(queue.update).toHaveBeenCalledWith(
							expect.objectContaining({
								...sent,
								deliveryProviderMessageId: messageId,
							}),
						);
					expectReceipt();
				},
			),
			{
				seed: 20261213,
				numRuns: 16,
				examples: [
					['msg-accepted', 'accepted', false],
					['msg-123', 'sent', false],
					['missing', 'queued', true],
				],
			},
		);
	});

	it('resolves a published template name from the logical template key', async () => {
		const reminder = {
			...confirmation,
			code: 'REM12345',
			qrCodeStoragePath: 'registrations/user-3/test-asset.png',
			name: 'Noelle',
			email: 'noelle.elf@example.com',
			templateKey: 'event-reminder',
		};
		db.setDocSnapshot('tmp_registrationemails/user-3', reminder);
		db.setDocSnapshot(
			'registrations/user-3',
			activeRegistration(
				'user-3',
				'REM12345',
				'Noelle',
				'noelle.elf@example.com',
			),
		);
		const fieldMappings = [
			{ name: 'guestName', mapping: 'firstName', sampleValue: 'Noelle' },
		];
		db.setDocSnapshot(
			'emailTemplates/special-reminder-2026/revisions/rev-3',
			{ deliveryProfile: 'event-reminder', fieldMappings },
		);
		db.setCollectionDocs('emailTemplates', [
			{
				id: 'special-reminder-2026',
				data: {
					key: 'special-reminder-2026',
					deliveryProfile: 'event-reminder',
					displayName: 'Event Reminder',
					subjectPart: 'Reminder',
					awsTemplateName: 'custom-event-reminder-v2',
					fieldMappings,
					publishedRevisionId: 'rev-3',
					publishedRevisionNumber: 3,
					publishedOn: new Date('2025-11-02T00:00:00.000Z'),
					createdOn: new Date('2025-11-01T00:00:00.000Z'),
					updatedOn: new Date('2025-11-02T00:00:00.000Z'),
				},
			},
		]);
		await send(snapshot(reminder, 'user-3'));
		const { input } = ses.mock.calls[0]?.[0] as {
			input: { Template: string; TemplateData: string };
		};
		expect(input.Template).toBe('custom-event-reminder-v2');
		expect(JSON.parse(input.TemplateData)).toEqual(
			expect.objectContaining({
				guestName: 'Noelle',
				firstName: 'Noelle',
			}),
		);
	});
	it('stops expired or malformed create events before any dependency read', async () => {
		const triggered = snapshot();
		const now = new Date().toISOString();
		for (const event of [
			{},
			{ eventId: 'missing-time' },
			{ eventTime: now },
			{ eventId: '', eventTime: now },
			{ eventId: 'x'.repeat(513), eventTime: now },
			{ eventId: 'invalid', eventTime: 'bad-time' },
		]) {
			await send(triggered, {
				eventId: undefined,
				eventTime: undefined,
				...event,
			});
		}
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 31, max: 1440 }),
				async (minutes) => {
					for (const direction of [-1, 1]) {
						const eventTime = new Date(
							Date.now() + direction * minutes * 60_000,
						).toISOString();
						await send(triggered, {
							eventId: 'outside-window',
							eventTime,
						});
					}
				},
			),
			{ seed: 20261213, numRuns: 12, examples: [[31]] },
		);
		expect(queue.get).not.toHaveBeenCalled();
		expect(ses).not.toHaveBeenCalled();
	});
});
