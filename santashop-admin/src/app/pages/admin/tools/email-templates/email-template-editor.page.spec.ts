import starter from '../../../../../assets/email-templates/2026/event-reminder-2026-en.json';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
	ActivatedRoute,
	convertToParamMap,
	provideRouter,
	Router,
} from '@angular/router';
import { AlertController } from '@ionic/angular/standalone';
import { EmailTemplateEditorPage } from './email-template-editor.page';
import {
	createActivatedRouteMock,
	provideAlertControllerMock,
	provideLoadingControllerMock,
	requireDefined,
} from '../../../../../test-helpers';
import { EmailTemplateService } from './email-template.service';
import { createMock, deferred } from '../../../../../../../test-helpers/vitest';
describe('EmailTemplateEditorPage', () => {
	let component: EmailTemplateEditorPage;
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
		alerts.create.mockResolvedValueOnce({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role }),
		} as never);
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
				EmailTemplateEditorPage,
				{
					provide: ChangeDetectorRef,
					useValue: { markForCheck: vi.fn() },
				},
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
		component = TestBed.inject(EmailTemplateEditorPage);
	});

	it('sends one preview when the same request is submitted twice', async () => {
		await component.ionViewWillEnter();
		component.testEmailForm.controls.recipientEmail.setValue(recipientEmail);
		await Promise.all([component.sendTestEmail(), component.sendTestEmail()]);
		expect(api.sendTestEmailTemplate).toHaveBeenCalledTimes(1);
	});

	it('keeps the last starter selected when the earlier download finishes later', async () => {
		Object.assign(TestBed.inject(ActivatedRoute).snapshot, { paramMap: convertToParamMap({}) });
		await component.ionViewWillEnter();
		const first = deferred<Response>();
		const fetchStarter = vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(first.promise)
			.mockResolvedValueOnce(Response.json(starter));
		const other = { ...starter.template, key: 'event-reminder-2026-es', language: 'es' };
		try {
			const pending = component.loadStarter(other.key);
			await component.loadStarter(starter.template.key);
			reply('confirm');
			first.resolve(Response.json({ ...starter, template: other }));
			await pending;
			expect(component.form.controls.key.value).toBe(starter.template.key);
			expect(alerts.create).not.toHaveBeenCalled();
		} finally {
			fetchStarter.mockRestore();
		}
	});

	it('leaves the next template alone if an earlier deletion dialog closes after navigation', async () => {
		await component.ionViewWillEnter();
		const decision = deferred<{ role: string }>();
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce({
			present: vi.fn(), onDidDismiss: () => decision.promise,
		});
		const pending = component.deleteTemplate();
		Object.assign(TestBed.inject(ActivatedRoute).snapshot, { paramMap: convertToParamMap({}) });
		await component.ionViewWillEnter();
		decision.resolve({ role: 'destructive' });
		await pending;
		expect(api.deleteEmailTemplate).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
	});

	it('does not replace a newly opened draft with the result of a previous save', async () => {
		await component.ionViewWillEnter();
		const save = deferred<{ template: typeof template; revision: typeof revision; html: string }>();
		api.saveEmailTemplateRevision.mockReturnValueOnce(save.promise);
		const pending = component.saveRevision();
		await vi.waitFor(() => expect(api.saveEmailTemplateRevision).toHaveBeenCalled());
		Object.assign(TestBed.inject(ActivatedRoute).snapshot, { paramMap: convertToParamMap({}) });
		await component.ionViewWillEnter();
		component.onHtmlChange('<p>My new draft</p>');
		save.resolve({ template, revision, html });
		await pending;
		expect(component.html()).toBe('<p>My new draft</p>');
		expect(component.isCreateMode()).toBe(true);
	});

	it('sends the current draft with detected fields from both the subject and HTML', async () => {
		await component.ionViewWillEnter();
		expect(component.fieldMappings.value).toMatchObject([
			{ name: 'firstName', mapping: 'firstName' },
			{ name: 'eventName', mapping: 'eventName' },
		]);
		component.testEmailForm.controls['recipientEmail'].setValue(
			recipientEmail,
		);
		await component.sendTestEmail();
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
		await component.ionViewWillEnter();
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

		await component.loadRevision(revision);

		expect(api.getEmailTemplateRevision).toHaveBeenCalledWith({
			key,
			revisionId: 'rev-1',
		});
		expect(component.selectedRevisionId()).toBe('rev-2');
		expect(component.form.controls.subjectPart.value).toBe(
			'Updated {{firstName}}',
		);
		expect(component.html()).toBe('<p>Updated {{firstName}}</p>');
	});

	it('normalizes field mappings to the selected delivery profile and refreshes preview HTML', async () => {
		await component.ionViewWillEnter();
		requireDefined(component.fieldMappings.at(0).get('mapping')).setValue(
			'unsupported.field',
		);

		component.form.controls.deliveryProfile.setValue('event-reminder');

		expect(
			requireDefined(component.fieldMappings.at(0).get('mapping')).value,
		).toBe('firstName');
		expect(component.previewHtml).toContain('Buddy');
	});

	it('keeps the new revision current after saving a draft in edit mode', async () => {
		await component.ionViewWillEnter();

		expect(component.isCreateMode()).toBe(false);
		api.saveEmailTemplateRevision.mockResolvedValue({
			template: {
				...template,
				currentRevisionId: 'rev-2',
				currentRevisionNumber: 2,
			},
			revision: { ...revision, id: 'rev-2', revisionNumber: 2 },
			html,
		});
		component.form.controls.notes.setValue('Updated copy');

		await component.saveRevision();

		expect(api.saveEmailTemplateRevision).toHaveBeenCalledWith(
			expect.objectContaining({
				key,
				html,
				notes: 'Updated copy',
			}),
		);
		expect(component.currentTemplate()?.currentRevisionId).toBe('rev-2');
		expect(component.revisions()[0].id).toBe('rev-2');
		expect(component.revisions()[0].revisionNumber).toBe(2);
	});

	it('keeps a newer revision when an earlier read arrives late', async () => {
		await component.ionViewWillEnter();
		const earlier = deferred<{ template: typeof template; revision: typeof revision; html: string }>();
		const next = { ...revision, id: 'rev-2', revisionNumber: 2 };
		api.getEmailTemplateRevision.mockReturnValueOnce(earlier.promise)
			.mockResolvedValueOnce({ template, revision: next, html: '<h1>New</h1>' });
		const pending = component.loadRevision(revision);
		await vi.waitFor(() => expect(api.getEmailTemplateRevision).toHaveBeenCalled());
		await component.loadRevision(next);
		earlier.resolve({ template, revision, html });
		await pending;
		expect(component.selectedRevisionId()).toBe('rev-2');
		expect(component.html()).toBe('<h1>New</h1>');
	});

	it('does not publish after a draft changes during confirmation', async () => {
		await component.ionViewWillEnter();
		const decision = deferred<{ role: string }>();
		const present = vi.fn();
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce({
			present, onDidDismiss: () => decision.promise,
		});
		const publish = component.publishTemplate();
		await vi.waitFor(() => expect(present).toHaveBeenCalled());
		component.onHtmlChange('<p>Changed while waiting</p>');
		decision.resolve({ role: 'confirm' });
		await publish;
		expect(api.publishEmailTemplate).not.toHaveBeenCalled();
		expect(component.hasUnsavedContent()).toBe(true);
	});

	it('does not reuse seasonal approval for a different delivery profile or language', async () => {
		const route = TestBed.inject(ActivatedRoute);
		route.snapshot = { ...route.snapshot, paramMap: convertToParamMap({}) } as ActivatedRoute['snapshot'];
		await component.ionViewWillEnter();
		const fields = component.form.controls;
		fields['seasonalReviewRequired'].setValue(true);
		component.confirmSeasonalReview(true);
		fields['deliveryProfile'].setValue('event-reminder');
		expect(fields['seasonalDetailsReviewed'].value).toBe(false);
		component.confirmSeasonalReview(true);
		fields['language'].setValue('es');
		expect(fields['seasonalDetailsReviewed'].value).toBe(false);
	});

	it('publishes the selected revision and marks it as current', async () => {
		await component.ionViewWillEnter();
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

		await component.publishTemplate();

		expect(api.publishEmailTemplate).toHaveBeenCalledExactlyOnceWith({
			key,
			revisionId: revision.id,
		});
		expect(component.currentTemplate()?.publishedRevisionId).toBe('rev-1');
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
			await component.ionViewWillEnter();

			const decision = deferred<{ role: string }>();
			const confirmation = {
				present: vi.fn(),
				onDidDismiss: vi.fn().mockReturnValue(decision.promise),
			};
			vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce(
				confirmation,
			);
			const publish = component.publishTemplate();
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
		await component.ionViewWillEnter();
		expect(component.isCreateMode()).toBe(true);
		expect(component.form.controls.key.enabled).toBe(true);
		expect(component.previewHtml).toBe('');
		await component.loadRevision(revision);
		await component.deleteTemplate();
		await component.sendTestEmail();
		await component.saveRevision();
		expect(api.getEmailTemplateRevision).not.toHaveBeenCalled();
		expect(api.deleteEmailTemplate).not.toHaveBeenCalled();
		expect(api.sendTestEmailTemplate).not.toHaveBeenCalled();
		expect(api.saveEmailTemplateRevision).not.toHaveBeenCalled();
		const fetchStarter = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(Response.json(starter));
		try {
			await component.loadStarter(starter.template.key);
		} finally {
			fetchStarter.mockRestore();
		}
		expect(component.html()).toBe(starter.template.html);
		expect(component.form.value).toMatchObject({
			key: starter.template.key,
			seasonalDetailsReviewed: false,
		});
		expect(component.revisions()).toEqual([]);
		expect(navigate).not.toHaveBeenCalled();
		api.saveEmailTemplateRevision.mockResolvedValueOnce({
			template: { ...template, key: starter.template.key },
			revision,
			html: starter.template.html,
		});
		await component.saveRevision();
		expect(navigate).toHaveBeenCalledWith(
			['/admin/email-templates', starter.template.key],
			{ replaceUrl: true },
		);
	});
	it('preserves an existing template when a starter fails or is declined and opens approved copies separately', async () => {
		await component.ionViewWillEnter();
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		const fetchStarter = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(new Response(null, { status: 404 }))
			.mockImplementation(async () => Response.json(starter));
		try {
			await component.loadStarter('unknown');
			expect(fetchStarter).not.toHaveBeenCalled();
			await component.loadStarter(starter.template.key);
			expect(alerts.create).toHaveBeenCalledWith(
				expect.objectContaining({
					message: 'Could not load the starter template.',
				}),
			);
			for (const role of ['cancel', 'confirm']) {
				reply(role);
				await component.loadStarter(starter.template.key);
				expect(component.html()).toBe(html);
				expect(component.currentTemplate()?.key).toBe(key);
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
		await component.ionViewWillEnter();
		component.currentTemplate.set({
			...template,
			publishedRevisionId: revision.id,
		});
		expect(component.revisionBadgeColor(revision)).toBe('success');
		expect(component.revisionBadgeColor({ ...revision, id: 'rev-2' })).toBe(
			'medium',
		);
	});

	it.each(['publish', 'delete'])(
		'keeps the editor open and reports a failed %s',
		async (action) => {
			await component.ionViewWillEnter();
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
			if (deleting) await component.deleteTemplate();
			else await component.publishTemplate();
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
		await component.ionViewWillEnter();
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		reply('cancel');
		await component.deleteTemplate();
		expect(api.deleteEmailTemplate).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
		reply('destructive');
		await component.deleteTemplate();
		expect(api.deleteEmailTemplate).toHaveBeenCalledExactlyOnceWith(key);
		expect(navigate).toHaveBeenCalledWith(['/admin/email-templates']);
	});
	it('invalidates seasonal review after content changes and blocks publication of unsaved edits', async () => {
		await component.ionViewWillEnter();
		component.form.controls.seasonalReviewRequired.setValue(true);
		for (const field of ['subjectPart', 'textPart', 'html'] as const) {
			component.confirmSeasonalReview(true);
			if (field === 'html')
				component.onHtmlChange('<p>Changed {{firstName}}</p>');
			else {
				component.form.controls[field].setValue('Edited {{firstName}}');
			}
			expect(
				component.form.controls.seasonalDetailsReviewed.value,
			).toBe(false);
		}
		await component.publishTemplate();
		expect(api.publishEmailTemplate).not.toHaveBeenCalled();
	});

	it('refreshes draft field mappings without saving or publishing an edit', async () => {
		await component.ionViewWillEnter();
		fc.assert(
			fc.property(fc.stringMatching(/^[a-z]{1,16}$/), (copy) => {
				const body = '<p>' + copy + ' {{firstName}}: {{dateTime}}</p>';
				component.onHtmlChange(body);
				expect(component.html()).toBe(body);
				expect(component.form.controls.key.value).toBe(key);
				expect(component.fieldMappings.value).toContainEqual(
					expect.objectContaining({ name: 'dateTime' }),
				);
				expect(component.previewHtml).toContain(copy);
			}),
			{ seed: 20261213, numRuns: 10 },
		);
		expect(api.saveEmailTemplateRevision).not.toHaveBeenCalled();
		expect(api.publishEmailTemplate).not.toHaveBeenCalled();
	});
});
