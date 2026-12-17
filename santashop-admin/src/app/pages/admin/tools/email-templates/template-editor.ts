import { TemplateDraft } from './template-draft';
import { AlertController, LoadingController } from '@santashop/core/ui';
import { Injectable, computed, inject, signal, OnDestroy } from '@angular/core';
import { NonNullableFormBuilder, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
	EMAIL_TEMPLATE_DELIVERY_PROFILES as DELIVERY_PROFILES,
	type EmailTemplateDetail, type EmailTemplateRevision, type EmailTemplateSummary, type SaveEmailTemplateRevisionRequest,
} from '@santashop/models';
import { downloadText } from '../../../../shared/helpers/download';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { adminMessage, confirmAdminAction, withAdminLoading } from '../../../../shared/preferences/admin-overlays';
import { deliveryProfileLabels } from './email-template-status';
import { EmailTemplateService } from './email-template.service';
import { MAX_TEMPLATE_FILE_BYTES, parseTemplatePackage, serializeTemplatePackage, validateTemplateHtml } from './email-template-transfer';

@Injectable()
export class TemplateEditor implements OnDestroy {
	public readonly draft = new TemplateDraft();
	private readonly language = inject(AdminLanguageService);
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly emailTemplateService = inject(EmailTemplateService);
	private readonly loadingController = inject(LoadingController);
	private readonly alerts = inject(AlertController);
	public readonly deliveryProfileOptions = Object.values(DELIVERY_PROFILES).map((value) => ({
		label: deliveryProfileLabels[value], value,
	}));
	public readonly starterOptions = this.deliveryProfileOptions.flatMap(({ value }) =>
		['en', 'es'].map((language) => ({
			key: value + '-2026-' + language,
			label: value.replaceAll('-', ' ') + ' · ' + (language === 'es' ? 'Español' : 'English'),
		})),
	);
	private draftId = 0;
	public readonly editorState = signal<'loading' | 'ready' | 'failed'>('loading');
	private writeId?: number;
	public readonly revisions = signal<EmailTemplateRevision[]>([]);
	public readonly currentTemplate = signal<EmailTemplateSummary | undefined>(undefined);
	public readonly selectedRevisionId = signal<string | undefined>(undefined);
	public readonly isCreateMode = computed(() => !this.currentTemplate());

	private readonly builder = inject(NonNullableFormBuilder);
	public readonly testEmailForm = this.builder.group({
		recipientEmail: ['', [Validators.required, Validators.email]],
	});

	public async loadEditor(): Promise<void> {
		const incoming = this.router.getCurrentNavigation()?.extras.state?.['emailTemplateDraft'] ??
			window.history.state?.['emailTemplateDraft'];
		if (incoming) {
			const draft = parseTemplatePackage(serializeTemplatePackage(incoming));
			window.history.replaceState({ ...window.history.state, emailTemplateDraft: undefined }, '');
			return this.beginDraft(draft);
		}
		const key = this.route.snapshot.paramMap.get('key');
		if (!key) return this.beginDraft();
		this.editorState.set('loading');
		await this.request('read', 'Loading template…', 'Could not load that template.',
			() => this.emailTemplateService.getEmailTemplate(key), (detail) => this.applyTemplateDetail(detail));
	}

	public ngOnDestroy(): void {
		this.draftId++;
		this.editorState.set('loading');
	}

	public revisionBadgeColor(revision: EmailTemplateRevision): string {
		return revision.id === this.currentTemplate()?.publishedRevisionId
			? 'success'
			: 'medium';
	}

	public async loadRevision(revision: EmailTemplateRevision): Promise<void> {
		const key = this.draft.values().key;
		if (!key) return;
		await this.request('read', 'Loading revision…', 'Could not load that revision.',
			() => this.emailTemplateService.getEmailTemplateRevision({ key, revisionId: revision.id }),
			({ revision: selected, html }) => {
				this.selectedRevisionId.set(selected.id);
				this.draft.applyContent(selected, html, selected.notes);
			});
	}

	public async sendTestEmail(): Promise<void> {
		const recipientEmail = this.testEmailForm.controls.recipientEmail.value;
		if (!recipientEmail || !this.testEmailForm.valid || !this.draft.html().trim()) {
			this.testEmailForm.markAllAsTouched();
			return this.showMessage('Validation',
				'Enter a valid recipient email and make sure the template has HTML before sending a test email.');
		}
		const preview = { recipientEmail, ...this.draft.content() };
		await this.request('write', 'Sending test email…', 'Could not send a test email.',
			() => this.emailTemplateService.sendTestEmailTemplate(preview),
			(result) => this.showMessage('Test email sent', () => this.language.text(
				'A rendered draft email was sent to {{v0}}.', { v0: result.recipientEmail },
			)));
	}

	public async saveRevision(): Promise<void> {
		if (!this.draft.form.valid || !this.draft.html().trim()) {
			this.draft.form.markAllAsTouched();
			return this.showMessage('Validation', 'Complete the required fields and add HTML before saving.');
		}
		const draft = this.draft.savePayload(this.isCreateMode());
		await this.request('write', 'Saving revision…', 'Could not save this revision.',
			() => this.emailTemplateService.saveEmailTemplateRevision(draft),
			async ({ template, revision, html }) => {
				this.applyTemplateDetail({
					template, currentHtml: html,
					revisions: [revision, ...this.revisions().filter((row) => row.id !== revision.id)],
				});
				if (draft.createOnly) {
					// Retire the create form before the edit route can expose a second editor.
					this.editorState.set('loading');
					const opened = await this.router.navigate(['/admin/email-templates', template.key], { replaceUrl: true });
					if (!opened) this.editorState.set('ready');
				}
				await this.showMessage('Saved', () => this.language.text('Revision r{{v0}} saved.', { v0: revision.revisionNumber }));
			});
	}

	public async publishTemplate(): Promise<void> {
		if (this.draft.hasUnsavedContent()) {
			return this.showMessage('Save this draft first', 'Save a revision before publishing these changes.');
		}
		const { key, deliveryProfile, language } = this.draft.values();
		const revisionId = this.selectedRevisionId();
		const profile = deliveryProfileLabels[deliveryProfile];
		if (!key || !revisionId || !profile) return;

		const locale = language === 'es' ? 'Spanish' : 'English';
		const fallbackNotice = locale === 'English' && deliveryProfile !== DELIVERY_PROFILES.waitingListCapacity
			? ' Spanish messages also use this template when no Spanish template is published.' : '';
		const id = this.draftId;
		const confirmed = await confirmAdminAction(this.alerts, () => ({
			header: 'Publish and activate template?',
			subHeader: this.language.text('{{v0}} · {{v1}}', {
				v0: this.language.text(profile), v1: this.language.text(locale),
			}),
			message: this.language.text(
				'Publishing makes this template active for all {{v0}} messages in {{v1}}. It replaces the template currently used for those messages.{{v2}}',
				{ v0: this.language.text(profile.toLowerCase()), v1: this.language.text(locale), v2: this.language.text(fallbackNotice) },
			),
		}), 'Publish and activate');
		if (!confirmed || id !== this.draftId || this.draft.hasUnsavedContent() || key !== this.draft.values().key ||
			revisionId !== this.selectedRevisionId()) return;

		await this.request('write', 'Publishing to AWS SES…', 'Publish failed.',
			() => this.emailTemplateService.publishEmailTemplate({ key, revisionId }),
			async ({ template, revision }) => {
				this.currentTemplate.set(template);
				this.revisions.update((rows) => rows.map((row) => row.id === revision.id ? revision : row));
				await this.showMessage('Published', () => this.language.text(
					'{{v0}} is now published to AWS SES as {{v1}}.',
					{ v0: template.displayName, v1: template.awsTemplateName },
				));
			});
	}

	public async deleteTemplate(): Promise<void> {
		const key = this.draft.values().key;
		if (!key || this.isCreateMode()) return;
		const id = this.draftId;
		const confirmed = await confirmAdminAction(this.alerts, () => ({
			header: 'Delete email template?',
			message: this.language.text(
				'Delete {{v0}} and all of its saved revisions? This cannot be undone.', { v0: key },
			),
		}), 'Delete', 'destructive');
		if (!confirmed || id !== this.draftId || key !== this.currentTemplate()?.key) return;
		await this.request('write', 'Deleting template…', 'Could not delete this template.',
			() => this.emailTemplateService.deleteEmailTemplate(key),
			async () => {
				const deletedDraft = this.draftId;
				const alert = await adminMessage(this.alerts, 'Deleted', () => this.language.text('{{v0}} was deleted.', { v0: key }));
				await alert.onDidDismiss();
				if (deletedDraft === this.draftId) await this.router.navigate(['/admin/email-templates']);
			});
	}

	private beginDraft(draft?: SaveEmailTemplateRevisionRequest): void {
		this.draftId++;
		this.editorState.set('ready');
		this.currentTemplate.set(undefined);
		this.revisions.set([]);
		this.selectedRevisionId.set(undefined);
		this.testEmailForm.reset();
		this.draft.begin(draft);
	}

	private applyTemplateDetail({ template, revisions, currentHtml }: EmailTemplateDetail): void {
		this.editorState.set('ready');
		this.currentTemplate.set(template);
		this.revisions.set(revisions);
		this.selectedRevisionId.set(template.currentRevisionId);
		this.testEmailForm.reset();
		this.draft.open(template, currentHtml ?? '');
	}

	public async importFile(file: File): Promise<void> {
		await this.importDraft('Could not import the template.', async () => {
			if (file.size > MAX_TEMPLATE_FILE_BYTES) throw new Error('Template files must not exceed 1 MB.');
			if (/\.json$/i.test(file.name)) return parseTemplatePackage(await file.text());
			if (!/\.html?$/i.test(file.name)) throw new Error('Choose a JSON or HTML template file.');
			const html = await file.text();
			validateTemplateHtml(html);
			return html;
		});
	}

	public async loadStarter(key: string): Promise<void> {
		if (!this.starterOptions.some((option) => option.key === key)) return;
		const failure = 'Could not load the starter template.';
		await this.importDraft(failure, async () => {
			const response = await fetch('assets/email-templates/2026/' + key + '.json');
			if (!response.ok) throw new Error(failure);
			return parseTemplatePackage(await response.text());
		});
	}

	private async importDraft(failure: string, read: () => Promise<string | SaveEmailTemplateRevisionRequest>): Promise<void> {
		const id = ++this.draftId;
		try {
			const draft = await read();
			if (id !== this.draftId) return;
			const confirmed = await this.confirmImport();
			if (!confirmed || id !== this.draftId) return;
			if (typeof draft === 'string') this.draft.onHtmlChange(draft);
			else if (this.route.snapshot.paramMap.get('key')) {
				// A refresh of an imported copy must never reopen its source record.
				await this.router.navigate(['/admin/email-templates/create'], { state: { emailTemplateDraft: draft } });
			} else this.beginDraft(draft);
		} catch (error) {
			if (id === this.draftId) await this.showError(error, failure);
		}
	}

	private async confirmImport(): Promise<boolean> {
		if (!this.draft.html() && !this.draft.values().subjectPart && !this.draft.form.dirty) return true;
		return confirmAdminAction(this.alerts, () => ({
			header: 'Replace editor draft?',
			message: 'This replaces the current editor content. Saved revisions stay available.',
		}), 'Replace draft', 'confirm', 'Keep editing');
	}

	public exportTemplate(format: 'json' | 'html'): void {
		try {
			const content = format === 'json' ? serializeTemplatePackage(this.draft.savePayload(this.isCreateMode())) : this.draft.html();
			if (format === 'html') validateTemplateHtml(content);
			const key = this.draft.values().key || 'email-template';
			downloadText(key + '.' + format, content, format === 'json' ? 'application/json' : 'text/html;charset=utf-8');
		} catch (error) {
			void this.showError(error, 'Could not export the template.');
		}
	}

	/** New selections supersede reads. Only one write may leave the current draft. */
	private async request<T>(
		mode: 'read' | 'write', message: string, failure: string,
		work: () => Promise<T>, apply: (result: T) => void | Promise<void>,
	): Promise<void> {
		if (mode === 'write' && this.writeId === this.draftId) return;
		const id = ++this.draftId;
		if (mode === 'write') this.writeId = id;
		try {
			const result = await withAdminLoading(this.loadingController, message, async () =>
				id === this.draftId ? { value: await work() } : undefined);
			if (result && id === this.draftId) await apply(result.value);
		} catch (error) {
			if (id !== this.draftId) return;
			if (this.editorState() === 'loading') this.editorState.set(mode === 'read' ? 'failed' : 'ready');
			await this.showError(error, failure);
		} finally {
			if (this.writeId === id) this.writeId = undefined;
		}
	}

	private async showMessage(header: string, message: string | (() => string)): Promise<void> {
		await adminMessage(this.alerts, header, message);
	}

	private async showError(error: unknown, fallback: string): Promise<void> {
		const err = error as { details?: string; message?: string };
		await this.showMessage('Something went wrong', err.details ?? err.message ?? fallback);
	}
}
