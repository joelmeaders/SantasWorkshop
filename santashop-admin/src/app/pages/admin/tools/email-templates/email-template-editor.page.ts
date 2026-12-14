import {
	AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, ViewChild, computed, inject, signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge } from 'rxjs';
import { type FormControl, type FormGroup, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
	AWS_TEMPLATE_NAME_PATTERN, TEMPLATE_KEY_PATTERN, EMAIL_TEMPLATE_DELIVERY_PROFILES as DELIVERY_PROFILES, EMAIL_TEMPLATE_RUNTIME_FIELDS as RUNTIME_FIELDS,
	type CustomerLanguage, type EmailTemplateContent, type EmailTemplateDetail, type EmailTemplateDeliveryProfile,
	type EmailTemplateFieldDefinition, type EmailTemplateRevision, type EmailTemplateSummary,
	type SaveEmailTemplateRevisionRequest,
} from '@santashop/models';
import {
	AlertController, IonCheckbox, IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
	IonContent, IonIcon, IonInput, IonItem, IonLabel, IonList, IonNote, IonSelect, IonSelectOption, IonTextarea,
	LoadingController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
	cloudUploadOutline, documentTextOutline, mailOutline, refreshOutline, saveOutline, trashOutline,
} from 'ionicons/icons';
import { downloadText } from '../../../../shared/helpers/download';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { adminMessage, confirmAdminAction, withAdminLoading } from '../../../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { deliveryProfileLabels } from './email-template-status';
import { EmailTemplateService } from './email-template.service';
import { EmailTemplateCodeEditorComponent } from './email-template-code-editor.component';
import { mergeTemplateFieldDefinitions, renderEmailTemplatePreview } from './email-template-editor.helpers';
import { MAX_TEMPLATE_FILE_BYTES, parseTemplatePackage, serializeTemplatePackage, validateTemplateHtml } from './email-template-transfer';

type MappingGroup = FormGroup<Record<keyof EmailTemplateFieldDefinition, FormControl<string>>>;

@Component({
	selector: 'admin-email-template-editor',
	templateUrl: './email-template-editor.page.html',
	styleUrls: ['./email-template-editor.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, ReactiveFormsModule, EmailTemplateCodeEditorComponent,
		IonCheckbox, IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonContent,
		IonIcon, IonInput, IonItem, IonLabel, IonList, IonNote, IonSelect, IonSelectOption, IonTextarea,
	],
})
export class EmailTemplateEditorPage implements AfterViewInit {
	public readonly language = inject(AdminLanguageService);
	private readonly changeDetector = inject(ChangeDetectorRef);
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly emailTemplateService = inject(EmailTemplateService);
	private readonly loadingController = inject(LoadingController);
	private readonly alerts = inject(AlertController);

	@ViewChild('previewFrame')
	private readonly previewFrame?: ElementRef<HTMLIFrameElement>;

	public readonly pageTitle = 'Email Template Editor';
	public readonly subjectPlaceholder =
		"Here's your ticket for {{eventName}}!";
	public readonly firstNameExample = '{{firstName}}';
	public readonly deliveryProfileOptions = Object.values(DELIVERY_PROFILES).map((value) => ({
		label: deliveryProfileLabels[value], value,
	}));
	protected readonly metadataFields = [
		{ name: 'displayName', label: 'Display name', placeholder: 'Registration Confirmation' },
		{ name: 'awsTemplateName', label: 'AWS SES template name', placeholder: 'dscs-registration-confirmation-v1' },
	];
	public readonly starterOptions = this.deliveryProfileOptions.flatMap(({ value }) =>
		['en', 'es'].map((language) => ({
			key: value + '-2026-' + language,
			label: value.replaceAll('-', ' ') + ' · ' + (language === 'es' ? 'Español' : 'English'),
		})),
	);
	private loadId = 0;
	private reviewedContent?: string;
	private savedContent?: string;
	public readonly html = signal('');
	public previewHtml = '';
	public readonly revisions = signal<EmailTemplateRevision[]>([]);
	public readonly currentTemplate = signal<EmailTemplateSummary | undefined>(undefined);
	public readonly selectedRevisionId = signal<string | undefined>(undefined);
	public readonly isCreateMode = computed(() => !this.currentTemplate());

	private readonly builder = inject(NonNullableFormBuilder);
	public readonly testEmailForm = this.builder.group({
		recipientEmail: ['', [Validators.required, Validators.email]],
	});
	public readonly fieldMappings = this.builder.array<MappingGroup>([]);
	public readonly form = this.builder.group({
		language: this.builder.control<CustomerLanguage>('en', Validators.required),
		textPart: '',
		seasonalReviewRequired: false,
		seasonalDetailsReviewed: false,
		key: ['', [Validators.required, Validators.pattern(TEMPLATE_KEY_PATTERN)]],
		deliveryProfile: this.builder.control<EmailTemplateDeliveryProfile>(DELIVERY_PROFILES.registrationConfirmation, Validators.required),
		displayName: ['', Validators.required],
		description: '',
		awsTemplateName: ['', [Validators.required, Validators.pattern(AWS_TEMPLATE_NAME_PATTERN)]],
		subjectPart: ['', Validators.required],
		notes: '',
		fieldMappings: this.fieldMappings,
	});

	constructor() {
		const { subjectPart, textPart, language, deliveryProfile } = this.form.controls;
		merge(subjectPart.valueChanges, textPart.valueChanges).pipe(takeUntilDestroyed()).subscribe(() => {
			this.invalidateReview();
			this.reconcileFieldMappings();
			this.refreshPreview();
		});
		language.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.invalidateReview());
		deliveryProfile.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.onDeliveryProfileChanged());
		this.fieldMappings.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
			this.invalidateReview();
			this.refreshPreview();
		});
		addIcons({ cloudUploadOutline, documentTextOutline, mailOutline, refreshOutline, saveOutline, trashOutline });
	}

	public async ionViewWillEnter(): Promise<void> {
		const id = ++this.loadId;
		const incoming = this.router.getCurrentNavigation()?.extras.state?.['emailTemplateDraft'] ??
			window.history.state?.['emailTemplateDraft'];
		if (!incoming) return this.loadTemplate(id);
		const draft = parseTemplatePackage(serializeTemplatePackage(incoming));
		window.history.replaceState({ ...window.history.state, emailTemplateDraft: undefined }, '');
		this.applyImportedDraft(draft);
	}

	public ngAfterViewInit(): void {
		this.syncPreviewFrame();
	}

	public revisionBadgeColor(revision: EmailTemplateRevision): string {
		return revision.id === this.currentTemplate()?.publishedRevisionId
			? 'success'
			: 'medium';
	}

	public availableRuntimeFields(): readonly string[] {
		return RUNTIME_FIELDS[this.form.controls.deliveryProfile.value];
	}

	private onDeliveryProfileChanged(): void {
		this.invalidateReview();
		const allowed = this.availableRuntimeFields();
		this.setFieldMappings(this.fieldMappings.getRawValue().map((field) => ({
			...field,
			mapping: [field.mapping, field.name].find((name) => allowed.includes(name)) ?? allowed[0] ?? 'firstName',
		})));
		this.refreshPreview();
	}

	public async loadRevision(revision: EmailTemplateRevision): Promise<void> {
		const key = this.form.controls.key.value;
		if (!key) return;
		const id = ++this.loadId;
		await this.run('Loading revision…', 'Could not load that revision.', async () => {
			const result = await this.emailTemplateService.getEmailTemplateRevision({ key, revisionId: revision.id });
			if (id !== this.loadId) return;
			this.selectedRevisionId.set(result.revision.id);
			this.applyContent(result.revision, result.html, result.revision.notes);
		});
	}

	public onHtmlChange(html: string): void {
		if (html !== this.html()) this.invalidateReview();
		this.html.set(html);
		this.reconcileFieldMappings();
		this.refreshPreview();
	}

	public refreshPreview(): void {
		this.previewHtml = renderEmailTemplatePreview(this.html(), this.fieldMappings.getRawValue());
		this.syncPreviewFrame();
	}

	public async sendTestEmail(): Promise<void> {
		const recipientEmail = this.testEmailForm.controls.recipientEmail.value;
		if (!recipientEmail || !this.testEmailForm.valid || !this.html().trim()) {
			this.testEmailForm.markAllAsTouched();
			return this.showMessage('Validation',
				'Enter a valid recipient email and make sure the template has HTML before sending a test email.');
		}
		await this.run('Sending test email…', 'Could not send a test email.', async () => {
			const result = await this.emailTemplateService.sendTestEmailTemplate({ recipientEmail, ...this.content() });
			await this.showMessage('Test email sent', () => this.language.text(
				'A rendered draft email was sent to {{v0}}.', { v0: result.recipientEmail },
			));
		});
	}

	public async saveRevision(): Promise<void> {
		if (!this.form.valid || !this.html().trim()) {
			this.form.markAllAsTouched();
			return this.showMessage('Validation', 'Complete the required fields and add HTML before saving.');
		}
		await this.run('Saving revision…', 'Could not save this revision.', async () => {
			const { template, revision, html } = await this.emailTemplateService.saveEmailTemplateRevision(this.buildSavePayload());
			this.applyTemplateDetail({
				template, currentHtml: html,
				revisions: [revision, ...this.revisions().filter((row) => row.id !== revision.id)],
			});
			await this.showMessage('Saved', () => this.language.text('Revision r{{v0}} saved.', { v0: revision.revisionNumber }));
			if (!this.route.snapshot.paramMap.get('key')) {
				await this.router.navigate(['/admin/email-templates', template.key], { replaceUrl: true });
			}
		});
	}

	public async publishTemplate(): Promise<void> {
		if (this.hasUnsavedContent()) {
			return this.showMessage('Save this draft first', 'Save a revision before publishing these changes.');
		}
		const { key, deliveryProfile, language } = this.form.getRawValue();
		const revisionId = this.selectedRevisionId();
		const profile = this.deliveryProfileOptions.find((option) => option.value === deliveryProfile)?.label;
		if (!key || !revisionId || !profile) return;

		const locale = language === 'es' ? 'Spanish' : 'English';
		const fallbackNotice = locale === 'English' && deliveryProfile !== DELIVERY_PROFILES.waitingListCapacity
			? ' Spanish messages also use this template when no Spanish template is published.' : '';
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
		if (!confirmed || this.hasUnsavedContent() || key !== this.form.controls.key.value ||
			revisionId !== this.selectedRevisionId()) return;

		await this.run('Publishing to AWS SES…', 'Publish failed.', async () => {
			const { template, revision } = await this.emailTemplateService.publishEmailTemplate({ key, revisionId });
			this.currentTemplate.set(template);
			this.revisions.update((rows) => rows.map((row) => row.id === revision.id ? revision : row));
			await this.showMessage('Published', () => this.language.text(
				'{{v0}} is now published to AWS SES as {{v1}}.',
				{ v0: template.displayName, v1: template.awsTemplateName },
			));
		});
	}

	public async deleteTemplate(): Promise<void> {
		const key = this.form.controls.key.value;
		if (!key || this.isCreateMode()) return;
		const confirmed = await confirmAdminAction(this.alerts, () => ({
			header: 'Delete email template?',
			message: this.language.text(
				'Delete {{v0}} and all of its saved revisions? This cannot be undone.', { v0: key },
			),
		}), 'Delete', 'destructive');
		if (!confirmed) return;

		try {
			await withAdminLoading(this.loadingController, 'Deleting template…', () =>
				this.emailTemplateService.deleteEmailTemplate(key));
			const alert = await adminMessage(this.alerts, 'Deleted', () =>
				this.language.text('{{v0}} was deleted.', { v0: key }));
			await alert.onDidDismiss();
			await this.router.navigate(['/admin/email-templates']);
		} catch (error) {
			await this.showError(error, 'Could not delete this template.');
		}
	}

	private async loadTemplate(id: number): Promise<void> {
		const key = this.route.snapshot.paramMap.get('key');
		if (!key) {
			this.beginDraft();
			this.form.reset(undefined, { emitEvent: false });
			this.testEmailForm.reset();
			this.html.set('');
			this.fieldMappings.clear({ emitEvent: false });
			this.refreshPreview();
			return;
		}
		await this.run('Loading template…', 'Could not load that template.', async () => {
			const detail = await this.emailTemplateService.getEmailTemplate(key);
			if (id === this.loadId) this.applyTemplateDetail(detail);
		});
	}

	private beginDraft(): void {
		this.currentTemplate.set(undefined);
		this.revisions.set([]);
		this.selectedRevisionId.set(undefined);
		this.savedContent = undefined;
		this.reviewedContent = undefined;
		this.form.enable({ emitEvent: false });
	}

	private applyTemplateDetail({ template, revisions, currentHtml }: EmailTemplateDetail): void {
		this.currentTemplate.set(template);
		this.revisions.set(revisions);
		this.selectedRevisionId.set(template.currentRevisionId);
		this.form.patchValue({
			key: template.key, language: template.language ?? 'en', deliveryProfile: template.deliveryProfile,
			awsTemplateName: template.awsTemplateName, displayName: template.displayName,
			description: template.description ?? '',
		}, { emitEvent: false });
		for (const key of ['key', 'language', 'deliveryProfile', 'awsTemplateName'] as const) {
			this.form.controls[key].disable({ emitEvent: false });
		}
		this.testEmailForm.reset();
		this.applyContent(template, currentHtml ?? '');
	}

	private applyContent(content: EmailTemplateContent, html: string, notes = ''): void {
		this.form.patchValue({
			notes, subjectPart: content.subjectPart, textPart: content.textPart ?? '',
			seasonalReviewRequired: content.seasonalReviewRequired ?? false,
			seasonalDetailsReviewed: content.seasonalDetailsReviewed ?? false,
		}, { emitEvent: false });
		this.html.set(html);
		this.setFieldMappings(content.fieldMappings);
		this.reviewedContent = content.seasonalDetailsReviewed ? this.contentSignature() : undefined;
		this.reconcileFieldMappings();
		this.refreshPreview();
		this.savedContent = this.draftSignature();
	}

	public confirmSeasonalReview(confirmed: boolean): void {
		this.form.controls.seasonalDetailsReviewed.setValue(confirmed);
		this.reviewedContent = confirmed ? this.contentSignature() : undefined;
	}
	public hasUnsavedContent(): boolean {
		return this.savedContent !== this.draftSignature();
	}
	private draftSignature(): string {
		return JSON.stringify([this.html(), this.form.getRawValue()]);
	}
	private contentSignature(): string {
		const { deliveryProfile, language, subjectPart, textPart, fieldMappings } = this.form.getRawValue();
		return JSON.stringify([this.html(), deliveryProfile, language, subjectPart, textPart, fieldMappings]);
	}

	private invalidateReview(): void {
		if (this.form.controls.seasonalDetailsReviewed.value) this.confirmSeasonalReview(false);
	}

	public async importFile(event: Event): Promise<void> {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		try {
			if (file.size > MAX_TEMPLATE_FILE_BYTES)
				throw new Error('Template files must not exceed 1 MB.');
			const content = await file.text();
			if (/\.json$/i.test(file.name)) {
				await this.importPackage(content);
			} else if (/\.html?$/i.test(file.name)) {
				validateTemplateHtml(content);
				if (await this.confirmImport()) this.onHtmlChange(content);
			} else throw new Error('Choose a JSON or HTML template file.');
		} catch (error) {
			await this.showError(error, 'Could not import the template.');
		} finally {
			input.value = '';
			this.changeDetector.markForCheck();
		}
	}
	public async loadStarter(key: string): Promise<void> {
		if (!this.starterOptions.some((option) => option.key === key)) return;
		try {
			const response = await fetch('assets/email-templates/2026/' + key + '.json');
			if (!response.ok) throw new Error('Could not load the starter template.');
			await this.importPackage(await response.text());
		} catch (error) {
			await this.showError(error, 'Could not load the starter template.');
		}
		this.changeDetector.markForCheck();
	}
	private async confirmImport(): Promise<boolean> {
		if (!this.html() && !this.form.controls.subjectPart.value && !this.form.dirty) return true;
		return confirmAdminAction(this.alerts, () => ({
			header: 'Replace editor draft?',
			message: 'This replaces the current editor content. Saved revisions stay available.',
		}), 'Replace draft', 'confirm', 'Keep editing');
	}

	private async importPackage(content: string): Promise<void> {
		const draft = parseTemplatePackage(content);
		if (!(await this.confirmImport())) return;
		// Navigate first so refreshing an imported draft cannot reopen the source record.
		if (this.route.snapshot.paramMap.get('key')) {
			await this.router.navigate(['/admin/email-templates/create'], { state: { emailTemplateDraft: draft } });
		} else this.applyImportedDraft(draft);
	}

	private applyImportedDraft(draft: SaveEmailTemplateRevisionRequest): void {
		this.beginDraft();
		this.form.reset({ ...draft, seasonalDetailsReviewed: false }, { emitEvent: false });
		this.html.set(draft.html);
		this.setFieldMappings(draft.fieldMappings);
		this.refreshPreview();
		this.changeDetector.markForCheck();
	}
	public exportTemplate(format: 'json' | 'html'): void {
		try {
			const content = format === 'json' ? serializeTemplatePackage(this.buildSavePayload()) : this.html();
			if (format === 'html') validateTemplateHtml(content);
			const key = this.form.controls.key.value || 'email-template';
			downloadText(key + '.' + format, content, format === 'json' ? 'application/json' : 'text/html;charset=utf-8');
		} catch (error) {
			void this.showError(error, 'Could not export the template.');
		}
	}

	private content(): EmailTemplateContent & { html: string } {
		const { language, textPart, seasonalReviewRequired, seasonalDetailsReviewed, deliveryProfile, subjectPart } =
			this.form.getRawValue();
		return {
			language, textPart, seasonalReviewRequired, deliveryProfile, subjectPart,
			seasonalDetailsReviewed: seasonalDetailsReviewed && this.reviewedContent === this.contentSignature(),
			html: this.html(), fieldMappings: this.fieldMappings.getRawValue(),
		};
	}

	private buildSavePayload(): SaveEmailTemplateRevisionRequest {
		const { key, displayName, description, awsTemplateName, notes } = this.form.getRawValue();
		return { key, displayName, description, awsTemplateName, notes, createOnly: this.isCreateMode(), ...this.content() };
	}

	private reconcileFieldMappings(): void {
		const { textPart, subjectPart, fieldMappings } = this.form.getRawValue();
		const merged = mergeTemplateFieldDefinitions(this.html() + '\n' + textPart, subjectPart, fieldMappings);
		if (merged.length !== fieldMappings.length || merged.some((field, i) => field.name !== fieldMappings[i].name)) {
			this.setFieldMappings(merged);
		}
	}

	private setFieldMappings(fields: EmailTemplateFieldDefinition[]): void {
		this.fieldMappings.clear({ emitEvent: false });
		const groups = fields.map(({ name, mapping, sampleValue, description = '' }) =>
			this.builder.group({ name, mapping, sampleValue, description }),
		);
		this.fieldMappings.push(groups, { emitEvent: false });
	}

	private async run(message: string, failure: string, work: () => Promise<void>): Promise<void> {
		try {
			await withAdminLoading(this.loadingController, message, work);
		} catch (error) {
			await this.showError(error, failure);
		}
	}

	private syncPreviewFrame(): void {
		if (this.previewFrame) this.previewFrame.nativeElement.srcdoc = this.previewHtml;
	}

	private async showMessage(header: string, message: string | (() => string)): Promise<void> {
		await adminMessage(this.alerts, header, message);
	}

	private async showError(error: unknown, fallback: string): Promise<void> {
		const err = error as { details?: string; message?: string };
		await this.showMessage('Something went wrong', err.details ?? err.message ?? fallback);
	}
}
