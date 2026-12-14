import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';
import { createCallableRequest } from '../../helpers/callable-context';

describe('isolated test email delivery', () => {
	let background: ReturnType<typeof createBackgroundAdminMock>;
	const constructSes = vi.fn();
	const enabled = vi.fn();
	const queuePath = 'tmp_registrationemails/message';
	const parentPath = 'registrations/parent';
	const date = new Date('2025-12-01');
	const parent = {
		uid: 'parent',
		qrcode: 'ABCD2345',
		firstName: 'Parent',
		emailAddress: 'parent@example.com',
	};
	const message = {
		registrationUid: parent.uid,
		code: parent.qrcode,
		name: parent.firstName,
		email: parent.emailAddress,
		formattedDateTime: 'December 12',
		deliveryState: 'queued',
	};

	const admin = { roles: ['admin'] };

	class Command {
		constructor(public readonly input: unknown) {}
	}
	beforeEach(() => {
		vi.resetModules();
		enabled.mockReset().mockResolvedValue(true);
		vi.doMock('../../../src/utility/email-sending', () => ({
			isEmailSendingEnabled: enabled,
		}));
		background = createBackgroundAdminMock();
		vi.doMock('firebase-admin', () => background.module);
		vi.doMock('@aws-sdk/client-ses', () => ({
			SESClient: class {
				constructor() {
					constructSes();
					throw new Error('SES must never be constructed.');
				}
			},
			SendEmailCommand: Command,
			SendTemplatedEmailCommand: Command,
			CreateTemplateCommand: Command,
			UpdateTemplateCommand: Command,
		}));
		vi.stubEnv('SANTASHOP_EMAIL_TRANSPORT', 'sink');
		vi.stubEnv('GCLOUD_PROJECT', 'santas-workshop-test');
		vi.stubEnv('GCP_PROJECT', 'santas-workshop-test');
		vi.stubEnv(
			'FIREBASE_CONFIG',
			JSON.stringify({ projectId: 'santas-workshop-test' }),
		);
		for (const key of Object.keys(process.env).filter((key) =>
			key.startsWith('AWS_'),
		))
			vi.stubEnv(key, undefined);
		constructSes.mockClear();
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		expect(constructSes).not.toHaveBeenCalled();
	});

	it('rejects production, conflicting project identity, credentials, and unknown modes', async () => {
		const { isEmailSink } =
			await import('../../../../scripts/load/functions/email-isolation');
		expect(isEmailSink()).toBe(true);
		vi.stubEnv('GCP_PROJECT', 'santas-workshop-193b5');
		expect(isEmailSink).toThrow('restricted');
		vi.stubEnv('GCP_PROJECT', 'santas-workshop-test');
		vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', '/unexpected');
		expect(isEmailSink).toThrow('AWS configuration');
		vi.stubEnv('AWS_WEB_IDENTITY_TOKEN_FILE', undefined);
		vi.stubEnv('SANTASHOP_EMAIL_TRANSPORT', 'typo');
		expect(isEmailSink).toThrow('Unknown email transport');
	});

	it('stores hash-only simulated receipts without recipients, links, or provider acceptance', async () => {
		const { recordSimulatedEmail } =
			await import('../../../../scripts/load/functions/email-isolation');
		await recordSimulatedEmail(
			'password-reset',
			{ secret: 'reset-link', email: 'person@example.com' },
			'receipt',
		);
		const write = background.getDocRef(
			'emailSinkReceipts/password-reset-receipt',
		).set.mock.calls[0][0];
		expect(write).toMatchObject({
			simulated: true,
			provider: 'test-sink',
			contentSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
			contentBytes: expect.any(Number),
		});
		expect(JSON.stringify(write)).not.toMatch(
			/reset-link|person@example.com|AcceptedOn|MessageId/,
		);
	});

	it('never delivers simulated or suppressed cancellations, even after sending is restored', async () => {
		const { default: send } =
			await import('../../../src/fn/sendRegistrationEmail');
		const queued = {
			...message,
			queueSource: 'registration-cancellation',
			cancellationLogId: 'cancel',
		};
		background.setDocSnapshot(parentPath, {
			...parent,
			cancelledOn: date,
			cancellationLogId: 'cancel',
		});
		const snapshot = { id: 'message', data: () => queued } as never;
		const queue = background.getDocRef(queuePath);
		const modes = ['sink', 'disabled', 'disabled-after-render'];
		const repeats = fc.integer({ min: 1, max: 5 });
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom(...modes),
				repeats,
				async (mode, n) => {
					const sink = mode === 'sink';
					vi.stubEnv(
						'SANTASHOP_EMAIL_TRANSPORT',
						sink ? 'sink' : 'ses',
					);
					enabled.mockReset().mockResolvedValue(sink);
					if (mode === 'disabled-after-render')
						enabled.mockResolvedValueOnce(true);
					background.setDocSnapshot(queuePath, queued);
					queue.update.mockClear();
					const event = {
						eventId: 'fixture-create',
						eventTime: new Date().toISOString(),
					};
					await send(snapshot, event);
					if (mode === 'disabled-after-render')
						expect(enabled).toHaveBeenCalledTimes(2);
					const receipt = sink
						? {
								deliveryState: 'simulated',
								deliverySinkReceiptId: 'registration-message',
							}
						: {
								deliveryState: 'suppressed',
								deliverySuppressionReason:
									'email-sending-disabled',
							};
					expect(queue.update).toHaveBeenCalledWith(
						expect.objectContaining(receipt),
					);
					vi.stubEnv('SANTASHOP_EMAIL_TRANSPORT', 'ses');
					enabled.mockResolvedValue(true);
					background.setDocSnapshot(queuePath, {
						...queued,
						...receipt,
					});
					queue.update.mockClear();
					for (let i = 0; i < n; i++) await send(snapshot, event);
					expect(queue.update).not.toHaveBeenCalled();
					expect(queue.set).not.toHaveBeenCalled();
					expect(
						background.getDocRef(parentPath).set,
					).not.toHaveBeenCalled();
					expect(constructSes).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261213,
				numRuns: 12,
				examples: modes.map((mode) => [mode, 1] as [string, number]),
			},
		);
	});

	it.each([true, false])(
		'acknowledges password resets without contacting SES (sink=%s)',
		async (sink) => {
			vi.stubEnv('FUNCTIONS_EMULATOR', 'false');
			vi.stubEnv('SANTASHOP_EMAIL_TRANSPORT', sink ? 'sink' : 'ses');
			enabled.mockResolvedValue(sink);
			background.getUserByEmail.mockResolvedValue({ uid: parent.uid });
			background.generatePasswordResetLink.mockResolvedValue(
				'https://example.com/reset?oobCode=secret',
			);
			background.setDocSnapshot('users/parent', {
				preferredLanguage: 'en',
			});
			const { default: reset } =
				await import('../../../src/fn/requestPasswordReset');
			await expect(
				reset(
					createCallableRequest({
						emailAddress: parent.emailAddress,
					}),
				),
			).resolves.toEqual({ accepted: true });
			expect(enabled).toHaveBeenCalled();
		},
	);

	it('renders a simulated preview and reports disabled mail to the administrator', async () => {
		const { default: send } =
			await import('../../../src/fn/callableSendTestEmailTemplate');
		const draft = {
			recipientEmail: parent.emailAddress,
			deliveryProfile: 'registration-confirmation' as const,
			subjectPart: 'Hello {{firstName}}',
			html: '<p>{{firstName}}</p>',
			fieldMappings: [
				{
					name: 'firstName',
					mapping: 'firstName',
					sampleValue: 'Parent',
				},
			],
		};
		expect(
			(await send(createCallableRequest(draft, admin))).renderedSubject,
		).toBe('Hello Parent');
		vi.stubEnv('SANTASHOP_EMAIL_TRANSPORT', 'ses');
		enabled.mockResolvedValue(false);
		const fields = [
			...draft.fieldMappings,
			{ name: 'eventName', mapping: 'eventName', sampleValue: 'Event' },
			{
				name: 'qrCodeUrl',
				mapping: 'qrCodeUrl',
				sampleValue: 'https://example.com/qr.png',
			},
		];
		const preview = {
			...draft,
			fieldMappings: fields,
			subjectPart: 'Ticket for {{eventName}}',
			html: '<img src="{{qrCodeUrl}}"><p>{{firstName}}</p>',
		};
		await expect(
			send(createCallableRequest(preview, admin)),
		).rejects.toMatchObject({
			code: 'failed-precondition',
			message: 'Email sending is disabled. No email was sent.',
		});
	});
	it('publishes a local revision without constructing an AWS template client', async () => {
		const mappings = [
			{ name: 'firstName', mapping: 'firstName', sampleValue: 'Parent' },
			{
				name: 'qrCodeUrl',
				mapping: 'qrCodeUrl',
				sampleValue: 'https://example.com/qr.png',
			},
		];
		background.setDocSnapshot('emailTemplates/registration-confirmation', {
			key: 'registration-confirmation',
			deliveryProfile: 'registration-confirmation',
			displayName: 'Confirmation',
			awsTemplateName: 'confirmation',
			currentRevisionId: 'rev-1',
			currentRevisionNumber: 1,
			fieldMappings: mappings,
		});
		background.setDocSnapshot(
			'emailTemplates/registration-confirmation/revisions/rev-1',
			{
				id: 'rev-1',
				templateKey: 'registration-confirmation',
				deliveryProfile: 'registration-confirmation',
				revisionNumber: 1,
				subjectPart: 'Hello {{firstName}}',
				htmlStoragePath: 'templates/rev-1.html',
				fieldMappings: mappings,
			},
		);
		background.setFileContents(
			'templates/rev-1.html',
			'<p>Hello {{firstName}}</p><img src="{{qrCodeUrl}}" alt="QR">',
		);
		const { default: publish } =
			await import('../../../src/fn/callablePublishEmailTemplate');
		await publish(
			createCallableRequest(
				{ key: 'registration-confirmation' },
				{ roles: ['admin'] },
			),
		);
		expect(
			background.getDocRef('emailTemplates/registration-confirmation')
				.set,
		).toHaveBeenCalledWith(
			expect.objectContaining({ publishedRevisionId: 'rev-1' }),
			{ merge: true },
		);
	});

	it('renders the published confirmation revision before recording simulated completion', async () => {
		const mappings = [
			{ name: 'firstName', mapping: 'firstName', sampleValue: 'Sample' },
		];
		background.setDocSnapshot('emailTemplates/confirmation', {
			key: 'confirmation',
			awsTemplateName: 'confirmation',
			publishedRevisionId: 'rev-1',
			fieldMappings: mappings,
		});
		background.setDocSnapshot(
			'emailTemplates/confirmation/revisions/rev-1',
			{
				subjectPart: 'Hello {{firstName}}',
				textPart: 'Welcome {{firstName}}',
				htmlStoragePath: 'templates/rev-1.html',
				fieldMappings: mappings,
			},
		);
		background.setFileContents(
			'templates/rev-1.html',
			'<p>Hello {{firstName}}</p>',
		);
		const qrCodeStoragePath = 'registrations/parent/qr.png';
		background.setDocSnapshot(parentPath, {
			...parent,
			qrCodeStoragePath,
			registrationSubmittedOn: date,
			reminderEmailQueuedOn: date,
			dateTimeSlot: { id: 'slot' },
		});
		const queued = {
			...message,
			deliveryRequestedOn: date,
			qrCodeStoragePath,
			templateKey: 'confirmation',
		};
		background.setDocSnapshot(queuePath, queued);
		const { default: send } =
			await import('../../../src/fn/sendRegistrationEmail');
		await send({ id: 'message', data: () => queued } as never, {
			eventId: 'fixture-create',
			eventTime: new Date().toISOString(),
		});
		expect(
			background.getFileRef('templates/rev-1.html').download,
		).toHaveBeenCalled();
		expect(background.getDocRef(queuePath).update).toHaveBeenCalledWith(
			expect.objectContaining({ deliveryState: 'simulated' }),
		);
		const { createHash } = await import('node:crypto');
		const content = JSON.stringify({
			subject: 'Hello Parent',
			html: '<p>Hello Parent</p>',
			text: 'Welcome Parent',
		});
		expect(
			background.getDocRef('emailSinkReceipts/registration-message').set,
		).toHaveBeenCalledWith(
			expect.objectContaining({
				contentSha256: createHash('sha256')
					.update(content)
					.digest('hex'),
			}),
		);
	});
});
