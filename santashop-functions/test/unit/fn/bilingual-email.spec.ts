import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	loadTriggerScheduledHandlers,
	sesSendMock,
} from '../helpers/trigger-scheduled.unit-helper';

describe('bilingual email delivery', () => {
	const testRoot = 'https://test.denversantaclausshop.org/';
	const cancellation = 'registration-cancellation';
	const message = 'tmp_registrationemails/message';
	afterEach(() => vi.unstubAllEnvs());

	async function deliver(
		profile: string,
		language: string,
		available: string[],
		day = 12,
		root = testRoot,
	): Promise<ReturnType<typeof createBackgroundAdminMock>> {
		const db = createBackgroundAdminMock();
		vi.stubEnv(
			'SANTASHOP_PASSWORD_RESET_CONTINUE_URL',
			root + '?mode=sign-in',
		);
		const now = new Date('2026-11-01T12:00:00Z');
		db.setDocSnapshot(
			'users/family',
			language ? { preferredLanguage: language } : {},
		);
		db.setDocSnapshot('registrations/family', {
			uid: 'family',
			firstName: 'María',
			emailAddress: 'family@example.com',
			qrcode: 'TICKET26',
			qrCodeStoragePath: 'registrations/family/ticket.png',
			registrationSubmittedOn: now,
			reminderEmailQueuedOn: now,
			...(profile === 'event-reminder'
				? { eventReminderQueuedOn: now }
				: {}),
			dateTimeSlot: { id: 'appointment' },
			...(profile === 'registration-cancellation'
				? { cancelledOn: now, cancellationLogId: 'cancel-1' }
				: {}),
		});
		db.setDocSnapshot(message, {
			registrationUid: 'family',
			name: 'María',
			email: 'family@example.com',
			code: 'TICKET26',
			qrCodeStoragePath: 'registrations/family/ticket.png',
			templateKey: profile,
			deliveryRequestedOn: now,
			formattedDateTime: 'Legacy appointment text',
			...(language && {
				appointmentDateTime: new Date(Date.UTC(2026, 11, day, 18)),
				queueSource: profile,
				cancellationLogId: 'cancel-1',
			}),
		});
		db.setCollectionDocs(
			'emailTemplates',
			available.map((locale) => ({
				id: profile + '-' + locale,
				data: {
					key: profile + '-' + locale,
					deliveryProfile: profile,
					language: locale,
					awsTemplateName: profile + '-' + locale,
					publishedRevisionId: 'published',
					publishedOn: now,
					fieldMappings: [{ name: 'guest', mapping: 'code' }], // An unpublished edit must not leak into delivery.
				},
			})),
		);
		for (const locale of available)
			db.setDocSnapshot(
				`emailTemplates/${profile}-${locale}/revisions/published`,
				{
					language: locale,
					deliveryProfile: profile,
					fieldMappings: [{ name: 'guest', mapping: 'firstName' }],
				},
			);

		const { sendNewRegistrationEmails } =
			await loadTriggerScheduledHandlers(db);
		sesSendMock.mockResolvedValue({ MessageId: 'accepted' });
		await sendNewRegistrationEmails({
			id: 'message',
			data: () => ({}),
		} as never);
		return db;
	}
	it('uses the published revision and localizes the appointment in the delivered language', async () => {
		const profiles = [
			'registration-confirmation',
			'event-reminder',
			cancellation,
		];
		const check = fc.asyncProperty(
			fc.constantFrom(...profiles),
			fc.constantFrom('en', 'es'),
			fc.boolean(),
			fc.integer({ min: 10, max: 28 }),
			async (profile, language, published, day) => {
				const locale = published ? language : 'en';
				const db = await deliver(profile, language, [locale], day);
				expect(sesSendMock).toHaveBeenCalledOnce();
				const { Template, TemplateData } =
					sesSendMock.mock.calls[0][0].input;
				expect(Template).toBe(profile + '-' + locale);
				const data = JSON.parse(TemplateData);
				expect(data).toMatchObject({
					registrationUrl: testRoot,
					guest: 'María',
				});
				expect(data.dateTime).toContain(
					locale === 'es' ? 'diciembre' : 'December',
				);
				expect(data.dateTime).toContain(String(day));
				expect(data.dateTime).toContain('11:00');
				if (profile === cancellation) {
					expect(data).not.toHaveProperty('code');
					expect(data).not.toHaveProperty('qrCodeUrl');
				}
				expect(db.getDocRef(message).update).toHaveBeenCalledWith(
					expect.objectContaining({
						requestedLanguage: language,
						deliveredLanguage: locale,
						selectedRevisionId: 'published',
						languageFallbackReason:
							locale === language ? false : expect.any(String),
					}),
				);
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 14,
			examples: profiles.flatMap(
				(p): [string, string, boolean, number][] => [
					[p, 'en', true, 12],
					[p, 'es', true, 12],
					[p, 'es', false, 12],
				],
			),
		});
	});
	it('defaults legacy profiles to English and preserves queued text', async () => {
		await deliver('registration-confirmation', '', ['en']);
		const { Template, TemplateData } = sesSendMock.mock.calls[0][0].input;
		expect(Template).toBe('registration-confirmation-en');
		expect(JSON.parse(TemplateData).dateTime).toBe(
			'Legacy appointment text',
		);
	});
	it.each([testRoot, 'https://register.denversantaclausshop.org/'])(
		'links cancellations back to %s without exposing a ticket',
		async (root) => {
			for (const language of ['en', 'es']) {
				await deliver(cancellation, language, [], 12, root);
				const { Subject, Body } =
					sesSendMock.mock.calls[0][0].input.Message;
				if (language === 'es') {
					expect(Subject.Data).toContain('cancelada');
					expect(Body.Text.Data).toContain('diciembre');
				}
				expect(Body.Html.Data).toContain(`href="${root}"`);
				expect(Body.Html.Data).toContain(
					language === 'es'
						? 'Inscribirme de nuevo'
						: 'Register again',
				);
				expect(Body.Text.Data).toContain(root);
				expect(Body.Text.Data).not.toContain('TICKET26');
				expect(Body.Html.Data).not.toMatch(/TICKET26|<img/);
			}
		},
	);
	it('records a missing template as failed without sending', async () => {
		const db = await deliver('event-reminder', 'es', []);
		expect(sesSendMock).not.toHaveBeenCalled();
		expect(db.getDocRef(message).update).toHaveBeenCalledWith(
			expect.objectContaining({ deliveryState: 'failed' }),
		);
	});
});

describe('preferred language callable', () => {
	it('updates only the authenticated customer profile', async () => {
		const db = createBackgroundAdminMock();
		db.setDocSnapshot('users/test-user-123', { firstName: 'María' });
		vi.resetModules();
		vi.doMock('firebase-admin', () => db.module);
		const { default: update } = await vi.importActual<
			typeof import('../../../src/fn/updatePreferredLanguage')
		>('../../../src/fn/updatePreferredLanguage');
		await update(
			createCallableRequest({
				preferredLanguage: 'es',
				uid: 'someone-else',
			} as never),
		);
		expect(db.getDocRef('users/test-user-123').set).toHaveBeenCalledWith(
			{ preferredLanguage: 'es' },
			{ merge: true },
		);
		expect(db.getDocRef('users/someone-else').set).not.toHaveBeenCalled();
		await expect(
			update(createCallableRequest({ preferredLanguage: 'fr' } as never)),
		).rejects.toMatchObject({ code: 'invalid-argument' });
		await expect(
			update({ data: { preferredLanguage: 'en' } } as never),
		).rejects.toMatchObject({ code: 'unauthenticated' });
	});
});
