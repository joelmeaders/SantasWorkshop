import * as fc from 'fast-check';
import type { SaveEmailTemplateRevisionRequest as Draft } from '@santashop/models';
import { beforeEach, describe, it, expect } from 'vitest';
import { createCallableRequest as request } from '../../helpers/callable-context';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';
import {
	loadEmailTemplateHandlers,
	sesSendMock as ses,
} from '../helpers/email-template.unit-helper';

describe('email template revisions', () => {
	let db: ReturnType<typeof createBackgroundAdminMock>;
	type Handlers = Awaited<ReturnType<typeof loadEmailTemplateHandlers>>;
	let save: Handlers['callableSaveEmailTemplateRevision'];
	let publish: Handlers['callablePublishEmailTemplate'];
	let preview: Handlers['callableSendTestEmailTemplate'];
	const admin = { roles: ['admin', 'checkin'] };
	const key = 'registration-confirmation';
	const path = 'emailTemplates/' + key;
	const recipientEmail = 'preview@example.com';
	const qr = 'https://example.com/test-qr.png';
	const draft: Draft = {
		key,
		deliveryProfile: key,
		displayName: 'Registration Confirmation',
		awsTemplateName: 'dscs-registration-confirmation-v1',
		subjectPart: 'Hello {{firstName}}',
		html: '<h1>Hello {{firstName}}</h1>',
		fieldMappings: [
			{ name: 'firstName', mapping: 'firstName', sampleValue: 'Buddy' },
		],
	};
	const ticket: Draft = {
		...draft,
		description: 'Main registration confirmation email',
		notes: 'Initial draft',
		html: '<html><head></head><body><img src="{{qrCodeUrl}}" alt="qr code image"><h1>Hello {{firstName}}</h1></body></html>',
		fieldMappings: [
			...draft.fieldMappings,
			{ name: 'qrCodeUrl', mapping: 'qrCodeUrl', sampleValue: qr },
		],
	};
	const denied = { code: 'permission-denied' };
	const invalid = { code: 'invalid-argument' };
	beforeEach(async () => {
		db = createBackgroundAdminMock();
		db.setCollectionDocs('emailTemplates', []);
		({
			callableSaveEmailTemplateRevision: save,
			callablePublishEmailTemplate: publish,
			callableSendTestEmailTemplate: preview,
		} = await loadEmailTemplateHandlers(db));
	});

	it('denies non-admin roles before writing or contacting SES', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.subarray(['checkin', 'stats', 'other']),
				async (roles) => {
					await expect(
						save(request(draft, { roles })),
					).rejects.toMatchObject(denied);
					await expect(
						preview(
							request({ ...draft, recipientEmail }, { roles }),
						),
					).rejects.toMatchObject(denied);
					await expect(
						publish(request({ key }, { roles })),
					).rejects.toMatchObject(denied);
					expect(db.runTransaction).not.toHaveBeenCalled();
					expect(ses).not.toHaveBeenCalled();
				},
			),
			{ seed: 20261213, numRuns: 8, examples: [[[]]] },
		);
	});

	it('stores HTML and publishes the saved revision with its placeholders intact, creating the SES template if missing', async () => {
		const { revision, template } = await save(request(ticket, admin));
		expect(revision.revisionNumber).toBe(1);
		expect(template).toMatchObject({
			currentRevisionId: revision.id,
			deliveryProfile: key,
		});
		expect(
			db.getFileRef(revision.htmlStoragePath).save,
		).toHaveBeenCalledWith(ticket.html, {
			contentType: 'text/html; charset=utf-8',
			resumable: false,
		});
		const metadata = db.getDocRef(path).set;
		expect(metadata).toHaveBeenCalledWith(
			expect.objectContaining({
				key,
				displayName: ticket.displayName,
				currentRevisionNumber: 1,
			}),
			undefined,
		);
		db.setDocSnapshot(path, { ...template });
		const legacy = { ...revision };
		delete legacy.textPart;
		db.setDocSnapshot(path + '/revisions/' + revision.id, legacy);
		ses.mockRejectedValueOnce(
			Object.assign(new Error('missing'), {
				name: 'TemplateDoesNotExistException',
			}),
		).mockResolvedValueOnce({ $metadata: { httpStatusCode: 200 } });
		const result = await publish(request({ key }, admin));
		expect(ses).toHaveBeenCalledTimes(2);
		const sent = ses.mock.calls[1]![0].input.Template;
		expect(sent.HtmlPart).toContain('<meta charset="utf-8">');
		expect(sent.TextPart).toBe('');
		expect(result.renderedHtml).toContain('{{firstName}}');
		expect(result.renderedHtml).toContain('src="{{qrCodeUrl}}"');
		expect(metadata).toHaveBeenCalledWith(
			expect.objectContaining({
				publishedRevisionId: revision.id,
				publishedRevisionNumber: 1,
			}),
			{ merge: true },
		);
	});

	it('renders sample values only for the preview recipient', async () => {
		const word = fc.stringMatching(/^[A-Za-z]{1,16}$/);
		await fc.assert(
			fc.asyncProperty(word, word, async (firstName, eventName) => {
				ses.mockClear().mockResolvedValue({
					$metadata: { httpStatusCode: 200 },
				});
				const subjectPart = 'Ticket for {{eventName}}';
				const fieldMappings: Draft['fieldMappings'] = [
					{
						name: 'firstName',
						mapping: 'firstName',
						sampleValue: firstName,
					},
					{
						name: 'eventName',
						mapping: 'eventName',
						sampleValue: eventName,
					},
					ticket.fieldMappings[1]!,
				];
				const { renderedSubject, renderedHtml } = await preview(
					request(
						{
							...ticket,
							recipientEmail,
							subjectPart,
							fieldMappings,
						},
						admin,
					),
				);
				expect(renderedSubject).toBe('Ticket for ' + eventName);
				expect(renderedHtml).toContain('Hello ' + firstName);
				expect(renderedHtml).toContain('src="' + qr + '"');
				expect(ses).toHaveBeenCalledOnce();
				expect(ses.mock.calls[0]![0].input).toMatchObject({
					Destination: { ToAddresses: [recipientEmail] },
					Message: {
						Subject: { Charset: 'UTF-8', Data: renderedSubject },
						Body: { Html: { Data: renderedHtml } },
					},
				});
			}),
			{ seed: 20261213, numRuns: 10, examples: [['Buddy', 'Toy Drive']] },
		);
	});

	it('removes orphaned uploads if metadata cannot be committed', async () => {
		db.runTransaction.mockRejectedValueOnce(
			new Error('firestore write failed'),
		);
		await expect(save(request(draft, admin))).rejects.toMatchObject({
			code: 'internal',
		});
		expect(
			db.getFileRef(path + '/revisions/generated-0.html').delete,
		).toHaveBeenCalledOnce();
	});

	it('rejects malformed mappings, recipients, profiles and conditional syntax before any write or send', async () => {
		await expect(
			publish(request({ key: 'Not Valid!' }, admin)),
		).rejects.toMatchObject(invalid);
		const letters = fc.stringMatching(/^[a-z]{1,24}$/);
		const mappings = fc.dictionary(fc.string(), fc.string());
		const revision = path + '/revisions/rev-1';
		const htmlStoragePath = revision + '.html';
		db.setFileContents(htmlStoragePath, draft.html);
		await fc.assert(
			fc.asyncProperty(letters, mappings, async (word, fieldMappings) => {
				const bad = {
					...draft,
					subjectPart: 'Hello {{#if firstName}}' + word + '{{/if}}',
				};
				await expect(
					save(
						request(
							{ ...draft, fieldMappings } as unknown as Draft,
							admin,
						),
					),
				).rejects.toMatchObject(invalid);
				await expect(save(request(bad, admin))).rejects.toMatchObject(
					invalid,
				);
				await expect(
					preview(request({ ...bad, recipientEmail }, admin)),
				).rejects.toMatchObject(invalid);
				await expect(
					preview(request({ ...draft, recipientEmail: word }, admin)),
				).rejects.toMatchObject(invalid);
				const summary = {
					key,
					currentRevisionId: 'rev-1',
					awsTemplateName: draft.awsTemplateName,
				};
				const record = {
					id: 'rev-1',
					templateKey: key,
					revisionNumber: 1,
					htmlStoragePath,
				};
				db.setDocSnapshot(path, {
					...summary,
					deliveryProfile: key,
					displayName: draft.displayName,
				});
				db.setDocSnapshot(revision, {
					...record,
					...bad,
					fieldMappings: [],
				});
				await expect(
					publish(request({ key }, admin)),
				).rejects.toMatchObject(invalid);
				db.setDocSnapshot(path, summary);
				db.setDocSnapshot(revision, {
					...record,
					...draft,
					deliveryProfile: 'unsupported-' + word,
				});
				await expect(
					publish(request({ key }, admin)),
				).rejects.toMatchObject(invalid);
				expect(db.runTransaction).not.toHaveBeenCalled();
				expect(ses).not.toHaveBeenCalled();
			}),
			{ seed: 20261213, numRuns: 12, examples: [['there', {}]] },
		);
	});

	it('locks the language, delivery profile and registered SES name while preserving seasonal review details', async () => {
		const imported: Draft = {
			...draft,
			key: 'spanish-2026',
			awsTemplateName: 'spanish-2026',
			language: 'es',
			html: '<p>Hola</p>',
			subjectPart: 'Hola',
			textPart: 'Hola',
			fieldMappings: [],
			seasonalReviewRequired: true,
			seasonalDetailsReviewed: false,
		};
		const { template, revision } = await save(request(imported, admin));
		expect(revision).toMatchObject({
			language: 'es',
			textPart: 'Hola',
			seasonalReviewRequired: true,
			seasonalDetailsReviewed: false,
		});
		db.setDocSnapshot('emailTemplates/' + imported.key, { ...template });
		const change = (patch: Partial<Draft>): ReturnType<typeof save> =>
			save(request({ ...imported, ...patch }, admin));
		await expect(change({ createOnly: true })).rejects.toMatchObject({
			code: 'already-exists',
		});
		await expect(change({ language: 'en' })).rejects.toMatchObject(invalid);
		await expect(
			change({ deliveryProfile: 'event-reminder' }),
		).rejects.toMatchObject(invalid);
		db.setDocSnapshot('emailTemplateNames/occupied', {
			templateKey: 'another',
		});
		await expect(
			change({ key: 'new', awsTemplateName: 'occupied' }),
		).rejects.toMatchObject({ code: 'already-exists' });
		await fc.assert(
			fc.asyncProperty(fc.nat(9999), async (n) => {
				await expect(
					change({ awsTemplateName: 'renamed-' + n }),
				).rejects.toMatchObject(invalid);
			}),
			{ seed: 20261213, numRuns: 8 },
		);
	});

	it('requires seasonal review, rejects remaining draft notes, and publishes plain text without replacing a newer draft', async () => {
		const summary = {
			key: 'seasonal',
			language: 'es',
			deliveryProfile: 'event-reminder',
			awsTemplateName: 'seasonal-es',
			subjectPart: 'New unsaved publication draft',
			fieldMappings: [],
			currentRevisionId: 'r2',
			seasonalReviewRequired: true,
		};
		const revision = {
			id: 'r1',
			language: 'es',
			deliveryProfile: 'event-reminder',
			htmlStoragePath: 'template.html',
			subjectPart: 'Tu visita',
			textPart: 'Hola',
			fieldMappings: [],
			seasonalReviewRequired: true,
			seasonalDetailsReviewed: false,
		};
		db.setDocSnapshot('emailTemplates/seasonal', summary);
		db.setDocSnapshot('emailTemplates/seasonal/revisions/r1', revision);
		db.setFileContents('template.html', '<p>POR CONFIRMAR</p>');
		const selected = request(
			{ key: 'seasonal', revisionId: 'r1' },
			{ roles: ['admin'] },
		);
		await expect(publish(selected)).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		expect(ses).not.toHaveBeenCalled();
		db.setDocSnapshot('emailTemplates/seasonal/revisions/r1', {
			...revision,
			seasonalDetailsReviewed: true,
		});
		await expect(publish(selected)).rejects.toThrow(
			'Replace the unconfirmed',
		);
		db.setFileContents('template.html', '<p>Hola</p>');
		await publish(selected);
		expect(ses.mock.calls[0][0].input.Template).toMatchObject({
			SubjectPart: 'Tu visita',
			TextPart: 'Hola',
		});
		expect(
			db.getDocRef('emailTemplates/seasonal').set,
		).toHaveBeenCalledWith(
			expect.objectContaining({
				currentRevisionId: 'r2',
				subjectPart: 'New unsaved publication draft',
				publishedRevisionId: 'r1',
			}),
			{ merge: true },
		);
	});
});
