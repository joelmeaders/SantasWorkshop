import { AlertController } from '@santashop/core/ui';
import starter from '../../../../../assets/email-templates/2026/event-reminder-2026-en.json';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
	ActivatedRoute,
	convertToParamMap,
	provideRouter,
	Router,
} from '@angular/router';
import { MAX_TEMPLATE_FILE_BYTES } from './email-template-transfer';
import { TemplateEditor } from './template-editor';
import {
	createActivatedRouteMock,
	provideAlertControllerMock,
	provideLoadingControllerMock,
	requireDefined,
} from '../../../../../test-helpers';
import { EmailTemplateService } from './email-template.service';
import { createMock, deferred } from '../../../../../../../test-helpers/vitest';
describe('TemplateEditor', () => {
	let editor: TemplateEditor;
	let api: Mocked<EmailTemplateService>;
	let alerts: Mocked<AlertController>;
	const key = 'registration-confirmation';
	const recipientEmail = 'preview@example.com';
	const html = '<h1>Hello {{firstName}}</h1>';
	const subjectPart = 'Ticket for {{eventName}}';
	const revision = {
		id: 'rev-1',
		templateKey: key,
		revisionNumber: 1,
		htmlStoragePath:
			'emailTemplates/registration-confirmation/revisions/rev-1.html',
		htmlFileName: 'registration-confirmation-revision-1.html',
		subjectPart,
		deliveryProfile: 'registration-confirmation' as const,
		fieldMappings: [
			{
				name: 'firstName',
				mapping: 'firstName' as const,
				sampleValue: 'Buddy',
			},
		],
		createdOn: new Date(),
	};
	const template = {
		key,
		deliveryProfile: revision.deliveryProfile,
		subjectPart,
		fieldMappings: revision.fieldMappings,
		displayName: 'Registration Confirmation',
		awsTemplateName: 'dscs-registration-confirmation-v1',
		currentRevisionId: revision.id,
		currentRevisionNumber: 1,
		createdOn: new Date(),
		updatedOn: new Date(),
	};
	const detail = { template, revisions: [revision], currentHtml: html };

	function reply(role: string): void {
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce({
			present: vi.fn(), onDidDismiss: vi.fn().mockResolvedValue({ role }),
		});
	}

	beforeEach(() => {
		api = createMock<EmailTemplateService>([
			'getEmailTemplate',
			'getEmailTemplateRevision',
			'saveEmailTemplateRevision',
			'publishEmailTemplate',
			'deleteEmailTemplate',
			'sendTestEmailTemplate',
		]);
		api.getEmailTemplate.mockResolvedValue(detail);
		api.sendTestEmailTemplate.mockResolvedValue({
			recipientEmail,
			renderedSubject: 'Ticket for Toy Drive',
			renderedHtml: '<h1>Hello Buddy</h1>',
		});

		const routeMock = createActivatedRouteMock();
		routeMock.snapshot = {
			...routeMock.snapshot,
			paramMap: convertToParamMap({ key }),
		} as NonNullable<ActivatedRoute['snapshot']>;

		TestBed.configureTestingModule({
			providers: [
				TemplateEditor,
				provideRouter([]),
				{ provide: ActivatedRoute, useValue: routeMock },
				provideAlertControllerMock(),
				provideLoadingControllerMock(),
				{
					provide: EmailTemplateService,
					useValue: api,
				},
			],
		});
		alerts = vi.mocked(TestBed.inject(AlertController));
		editor = TestBed.inject(TemplateEditor);
	});

	it('can retry an unavailable template and retains local edits when a save fails', async () => {
		api.getEmailTemplate.mockRejectedValueOnce({ details: 'Access denied' });
		await editor.loadEditor();
		expect(editor.editorState()).toBe('failed');
		expect(alerts.create).toHaveBeenCalledWith(expect.objectContaining({ message: 'Access denied' }));
		await editor.loadEditor();
		editor.draft.onHtmlChange('<p>Pending</p>');
		api.saveEmailTemplateRevision.mockRejectedValueOnce(new Error('Offline'));
		await editor.saveRevision();
		expect(editor.editorState()).toBe('ready');
		expect(editor.draft.html()).toBe('<p>Pending</p>');
		expect(editor.draft.hasUnsavedContent()).toBe(true);
		expect(editor.revisions()).toEqual([revision]);
	});

	it('imports HTML only on approval and opens a validated JSON copy under a new key', async () => {
		await editor.loadEditor();
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		for (const file of [
			new File(['bad'], 'image.png'), new File(['{}'], 'bad.json'),
			new File(['x'.repeat(MAX_TEMPLATE_FILE_BYTES + 1)], 'large.html'),
		]) {
			await editor.importFile(file);
			expect(editor.draft.html()).toBe(html);
			expect(alerts.create).toHaveBeenLastCalledWith(expect.objectContaining({ header: 'Something went wrong' }));
		}
		const replacement = '<p>Ready</p>';
		for (const role of ['cancel', 'confirm']) {
			reply(role);
			await editor.importFile(new File([replacement], 'new.HTML'));
			expect(editor.draft.html()).toBe(role === 'confirm' ? replacement : html);
		}
		expect(navigate).not.toHaveBeenCalled();
		reply('confirm');
		await editor.importFile(new File([JSON.stringify(starter)], 'copy.json'));
		expect(navigate).toHaveBeenCalledExactlyOnceWith(['/admin/email-templates/create'], {
			state: { emailTemplateDraft: expect.objectContaining({ key: starter.template.key, html: starter.template.html }) },
		});
		expect(api.saveEmailTemplateRevision).not.toHaveBeenCalled();
	});

	it('sends one preview when the same request is submitted twice', async () => {
		await editor.loadEditor();
		editor.testEmailForm.controls.recipientEmail.setValue(recipientEmail);
		await Promise.all([editor.sendTestEmail(), editor.sendTestEmail()]);
		expect(api.sendTestEmailTemplate).toHaveBeenCalledTimes(1);
	});

	it('keeps the last starter selected when the earlier download finishes later', async () => {
		Object.assign(TestBed.inject(ActivatedRoute).snapshot, { paramMap: convertToParamMap({}) });
		await editor.loadEditor();
		const first = deferred<Response>();
		const fetchStarter = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(first.promise)
			.mockResolvedValueOnce(Response.json(starter));
		const other = { ...starter.template, key: 'event-reminder-2026-es', language: 'es' };
		try {
			const pending = editor.loadStarter(other.key);
			await editor.loadStarter(starter.template.key);
			reply('confirm');
			first.resolve(Response.json({ ...starter, template: other }));
			await pending;
			expect(editor.draft.form.controls.key.value).toBe(starter.template.key);
			expect(alerts.create).not.toHaveBeenCalled();
		} finally {
			fetchStarter.mockRestore();
		}
	});

	it('leaves the next template alone if an earlier deletion dialog closes after navigation', async () => {
		await editor.loadEditor();
		const decision = deferred<{ role: string }>();
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce({
			present: vi.fn(), onDidDismiss: () => decision.promise,
		});
		const pending = editor.deleteTemplate();
		Object.assign(TestBed.inject(ActivatedRoute).snapshot, { paramMap: convertToParamMap({}) });
		await editor.loadEditor();
		decision.resolve({ role: 'destructive' });
		await pending;
		expect(api.deleteEmailTemplate).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
	});

	it('does not replace a newly opened draft with the result of a previous save', async () => {
		await editor.loadEditor();
		const save = deferred<{ template: typeof template; revision: typeof revision; html: string }>();
		api.saveEmailTemplateRevision.mockReturnValueOnce(save.promise);
		const pending = editor.saveRevision();
		await vi.waitFor(() => expect(api.saveEmailTemplateRevision).toHaveBeenCalled());
		Object.assign(TestBed.inject(ActivatedRoute).snapshot, { paramMap: convertToParamMap({}) });
		await editor.loadEditor();
		editor.draft.onHtmlChange('<p>My new draft</p>');
		save.resolve({ template, revision, html });
		await pending;
		expect(editor.draft.html()).toBe('<p>My new draft</p>');
		expect(editor.isCreateMode()).toBe(true);
	});

	it('sends the current draft with detected fields from both the subject and HTML', async () => {
		await editor.loadEditor();
		expect(editor.draft.fieldMappings.value).toMatchObject([
			{ name: 'firstName', mapping: 'firstName' },
			{ name: 'eventName', mapping: 'eventName' },
		]);
		editor.testEmailForm.controls['recipientEmail'].setValue(
			recipientEmail,
		);
		await editor.sendTestEmail();
		expect(api.sendTestEmailTemplate).toHaveBeenCalledWith(
			expect.objectContaining({
				recipientEmail,
				deliveryProfile: key,
				subjectPart,
				html,
			}),
		);
	});

	it('loads a selected historical revision into the editable draft', async () => {
		await editor.loadEditor();
		const subjectPart = 'Updated {{firstName}}';
		const updated = '<p>Updated {{firstName}}</p>';
		api.getEmailTemplateRevision.mockResolvedValue({
			template,
			revision: {
				...revision,
				id: 'rev-2',
				revisionNumber: 2,
				subjectPart,
			},
			html: updated,
		});

		await editor.loadRevision(revision);

		expect(api.getEmailTemplateRevision).toHaveBeenCalledWith({
			key,
			revisionId: 'rev-1',
		});
		expect(editor.selectedRevisionId()).toBe('rev-2');
		expect(editor.draft.form.controls.subjectPart.value).toBe(
			'Updated {{firstName}}',
		);
		expect(editor.draft.html()).toBe('<p>Updated {{firstName}}</p>');
	});

	it('normalizes field mappings to the selected delivery profile and refreshes preview HTML', async () => {
		await editor.loadEditor();
		requireDefined(editor.draft.fieldMappings.at(0).get('mapping')).setValue(
			'unsupported.field',
		);

		editor.draft.form.controls.deliveryProfile.setValue('event-reminder');

		expect(
			requireDefined(editor.draft.fieldMappings.at(0).get('mapping')).value,
		).toBe('firstName');
		expect(editor.draft.previewHtml()).toContain('Buddy');
	});

	it('keeps the new revision current after saving a draft in edit mode', async () => {
		await editor.loadEditor();

		expect(editor.isCreateMode()).toBe(false);
		api.saveEmailTemplateRevision.mockResolvedValue({
			template: {
				...template,
				currentRevisionId: 'rev-2',
				currentRevisionNumber: 2,
			},
			revision: { ...revision, id: 'rev-2', revisionNumber: 2 },
			html,
		});
		editor.draft.form.controls.notes.setValue('Updated copy');

		await editor.saveRevision();

		expect(api.saveEmailTemplateRevision).toHaveBeenCalledWith(
			expect.objectContaining({
				key,
				html,
				notes: 'Updated copy',
			}),
		);
		expect(editor.currentTemplate()?.currentRevisionId).toBe('rev-2');
		expect(editor.revisions()[0].id).toBe('rev-2');
		expect(editor.revisions()[0].revisionNumber).toBe(2);
	});

	it('keeps a newer revision when an earlier read arrives late', async () => {
		await editor.loadEditor();
		const earlier = deferred<{ template: typeof template; revision: typeof revision; html: string }>();
		const next = { ...revision, id: 'rev-2', revisionNumber: 2 };
		api.getEmailTemplateRevision.mockReturnValueOnce(earlier.promise)
			.mockResolvedValueOnce({ template, revision: next, html: '<h1>New</h1>' });
		const pending = editor.loadRevision(revision);
		await vi.waitFor(() => expect(api.getEmailTemplateRevision).toHaveBeenCalled());
		await editor.loadRevision(next);
		earlier.resolve({ template, revision, html });
		await pending;
		expect(editor.selectedRevisionId()).toBe('rev-2');
		expect(editor.draft.html()).toBe('<h1>New</h1>');
	});

	it('does not publish after a draft changes during confirmation', async () => {
		await editor.loadEditor();
		const decision = deferred<{ role: string }>();
		const present = vi.fn();
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce({
			present, onDidDismiss: () => decision.promise,
		});
		const publish = editor.publishTemplate();
		await vi.waitFor(() => expect(present).toHaveBeenCalled());
		editor.draft.onHtmlChange('<p>Changed while waiting</p>');
		decision.resolve({ role: 'confirm' });
		await publish;
		expect(api.publishEmailTemplate).not.toHaveBeenCalled();
		expect(editor.draft.hasUnsavedContent()).toBe(true);
	});

	it('does not reuse seasonal approval for a different delivery profile or language', async () => {
		const route = TestBed.inject(ActivatedRoute);
		route.snapshot = { ...route.snapshot, paramMap: convertToParamMap({}) } as ActivatedRoute['snapshot'];
		await editor.loadEditor();
		const fields = editor.draft.form.controls;
		fields['seasonalReviewRequired'].setValue(true);
		editor.draft.confirmSeasonalReview(true);
		fields['deliveryProfile'].setValue('event-reminder');
		expect(fields['seasonalDetailsReviewed'].value).toBe(false);
		editor.draft.confirmSeasonalReview(true);
		fields['language'].setValue('es');
		expect(fields['seasonalDetailsReviewed'].value).toBe(false);
	});

	it('publishes the selected revision and marks it as current', async () => {
		await editor.loadEditor();
		reply('confirm');
		api.publishEmailTemplate.mockResolvedValue({
			template: {
				...template,
				publishedRevisionId: 'rev-1',
				publishedRevisionNumber: 1,
			},
			revision,
			renderedHtml: '<h1>Hello Buddy</h1>',
		});

		await editor.publishTemplate();

		expect(api.publishEmailTemplate).toHaveBeenCalledExactlyOnceWith({
			key,
			revisionId: revision.id,
		});
		expect(editor.currentTemplate()?.publishedRevisionId).toBe('rev-1');
	});

	it.each([
		['en', 'English'],
		['es', 'Spanish'],
	] as const)(
		'explains customer delivery in %s and waits for approval before publishing',
		async (language, languageLabel) => {
			api.getEmailTemplate.mockResolvedValue({
				...detail,
				template: { ...detail.template, language },
			});
			await editor.loadEditor();

			const decision = deferred<{ role: string }>();
			const confirmation = {
				present: vi.fn(),
				onDidDismiss: vi.fn().mockReturnValue(decision.promise),
			};
			vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce(
				confirmation,
			);
			const publish = editor.publishTemplate();
			await vi.waitFor(() =>
				expect(confirmation.present).toHaveBeenCalled(),
			);
			expect(api.publishEmailTemplate).not.toHaveBeenCalled();
			expect(alerts.create).toHaveBeenCalledWith(
				expect.objectContaining({
					header: 'Publish and activate template?',
					subHeader: `Registration confirmation · ${languageLabel}`,
					message: expect.stringContaining(
						`active for all registration confirmation messages in ${languageLabel}`,
					),
					buttons: [
						{ text: 'Cancel', role: 'cancel' },
						{ text: 'Publish and activate', role: 'confirm' },
					],
				}),
			);
			expect(confirmation.onDidDismiss).toHaveBeenCalledOnce();
			decision.resolve({ role: 'cancel' });
			await publish;
			expect(api.publishEmailTemplate).not.toHaveBeenCalled();
		},
	);

	it('uses a starter as an unsaved, unreviewed draft and only navigates after the first save', async () => {
		Object.assign(TestBed.inject(ActivatedRoute).snapshot, {
			paramMap: convertToParamMap({}),
		});
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		await editor.loadEditor();
		expect(editor.isCreateMode()).toBe(true);
		expect(editor.draft.form.controls.key.enabled).toBe(true);
		expect(editor.draft.previewHtml()).toBe('');
		await editor.loadRevision(revision);
		await editor.deleteTemplate();
		await editor.sendTestEmail();
		await editor.saveRevision();
		expect(api.getEmailTemplateRevision).not.toHaveBeenCalled();
		expect(api.deleteEmailTemplate).not.toHaveBeenCalled();
		expect(api.sendTestEmailTemplate).not.toHaveBeenCalled();
		expect(api.saveEmailTemplateRevision).not.toHaveBeenCalled();
		const fetchStarter = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(Response.json(starter));
		try {
			await editor.loadStarter(starter.template.key);
		} finally {
			fetchStarter.mockRestore();
		}
		expect(editor.draft.html()).toBe(starter.template.html);
		expect(editor.draft.form.value).toMatchObject({
			key: starter.template.key,
			seasonalDetailsReviewed: false,
		});
		expect(editor.revisions()).toEqual([]);
		expect(navigate).not.toHaveBeenCalled();
		api.saveEmailTemplateRevision.mockResolvedValueOnce({
			template: { ...template, key: starter.template.key },
			revision,
			html: starter.template.html,
		});
		await editor.saveRevision();
		expect(navigate).toHaveBeenCalledWith(
			['/admin/email-templates', starter.template.key],
			{ replaceUrl: true },
		);
	});
	it('preserves an existing template when a starter fails or is declined and opens approved copies separately', async () => {
		await editor.loadEditor();
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		const fetchStarter = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(new Response(null, { status: 404 }))
			.mockImplementation(async () => Response.json(starter));
		try {
			await editor.loadStarter('unknown');
			expect(fetchStarter).not.toHaveBeenCalled();
			await editor.loadStarter(starter.template.key);
			expect(alerts.create).toHaveBeenCalledWith(
				expect.objectContaining({
					message: 'Could not load the starter template.',
				}),
			);
			for (const role of ['cancel', 'confirm']) {
				reply(role);
				await editor.loadStarter(starter.template.key);
				expect(editor.draft.html()).toBe(html);
				expect(editor.currentTemplate()?.key).toBe(key);
				expect(navigate).toHaveBeenCalledTimes(
					Number(role === 'confirm'),
				);
			}
			expect(navigate).toHaveBeenCalledWith(
				['/admin/email-templates/create'],
				{
					state: {
						emailTemplateDraft: expect.objectContaining({
							key: starter.template.key,
							html: starter.template.html,
						}),
					},
				},
			);
			expect(api.saveEmailTemplateRevision).not.toHaveBeenCalled();
		} finally {
			fetchStarter.mockRestore();
		}
	});
	it('distinguishes the active revision from an unpublished revision', async () => {
		await editor.loadEditor();
		editor.currentTemplate.set({
			...template,
			publishedRevisionId: revision.id,
		});
		expect(editor.revisionBadgeColor(revision)).toBe('success');
		expect(editor.revisionBadgeColor({ ...revision, id: 'rev-2' })).toBe(
			'medium',
		);
	});

	it.each(['publish', 'delete'])(
		'keeps the editor open and reports a failed %s',
		async (action) => {
			await editor.loadEditor();
			const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
			const deleting = action === 'delete';
			reply(deleting ? 'destructive' : 'confirm');
			const message = deleting
				? 'Template deletion unavailable'
				: 'SES unavailable';
			const operation = deleting
				? api.deleteEmailTemplate
				: api.publishEmailTemplate;
			operation.mockRejectedValueOnce(new Error(message));
			if (deleting) await editor.deleteTemplate();
			else await editor.publishTemplate();
			expect(alerts.create).toHaveBeenCalledWith(
				expect.objectContaining({
					header: 'Something went wrong',
					message,
				}),
			);
			expect(navigate).not.toHaveBeenCalled();
		},
	);

	it('leaves the editor after confirmed deletion only', async () => {
		await editor.loadEditor();
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		reply('cancel');
		await editor.deleteTemplate();
		expect(api.deleteEmailTemplate).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
		reply('destructive');
		await editor.deleteTemplate();
		expect(api.deleteEmailTemplate).toHaveBeenCalledExactlyOnceWith(key);
		expect(navigate).toHaveBeenCalledWith(['/admin/email-templates']);
	});
	it.each(['mapping', 'subject'])(
		'keeps approval for internal notes but revokes it even when a %s change is undone',
		async (edit) => {
			await editor.loadEditor();
			const { draft } = editor;
			draft.confirmSeasonalReview(true);
			draft.form.controls.notes.setValue('Reviewed by staff');
			expect(draft.content().seasonalDetailsReviewed).toBe(true);
			const field = edit === 'mapping' ? draft.fieldMappings.at(0).controls.mapping : draft.form.controls.subjectPart;
			const original = field.value;
			field.setValue('lastName');
			field.setValue(original);
			expect(draft.savePayload(false).seasonalDetailsReviewed).toBe(false);
		},
	);

	it('invalidates seasonal review after content changes and blocks publication of unsaved edits', async () => {
		await editor.loadEditor();
		editor.draft.form.controls.seasonalReviewRequired.setValue(true);
		for (const field of ['subjectPart', 'textPart', 'html'] as const) {
			editor.draft.confirmSeasonalReview(true);
			if (field === 'html')
				editor.draft.onHtmlChange('<p>Changed {{firstName}}</p>');
			else {
				editor.draft.form.controls[field].setValue('Edited {{firstName}}');
			}
			expect(
				editor.draft.form.controls.seasonalDetailsReviewed.value,
			).toBe(false);
		}
		await editor.publishTemplate();
		expect(api.publishEmailTemplate).not.toHaveBeenCalled();
	});

	it('refreshes draft field mappings without saving or publishing an edit', async () => {
		await editor.loadEditor();
		fc.assert(
			fc.property(fc.stringMatching(/^[a-z]{1,16}$/), (copy) => {
				const body = '<p>' + copy + ' {{firstName}}: {{dateTime}}</p>';
				editor.draft.onHtmlChange(body);
				expect(editor.draft.html()).toBe(body);
				expect(editor.draft.form.controls.key.value).toBe(key);
				expect(editor.draft.fieldMappings.value).toContainEqual(
					expect.objectContaining({ name: 'dateTime' }),
				);
				expect(editor.draft.previewHtml()).toContain(copy);
			}),
			{ seed: 20261213, numRuns: 10 },
		);
		expect(api.saveEmailTemplateRevision).not.toHaveBeenCalled();
		expect(api.publishEmailTemplate).not.toHaveBeenCalled();
	});
});
