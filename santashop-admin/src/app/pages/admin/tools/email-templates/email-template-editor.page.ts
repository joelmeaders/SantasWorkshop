import {
	AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, ViewChild, inject, signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, UntypedFormArray, UntypedFormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
	EMAIL_TEMPLATE_DELIVERY_PROFILES as DELIVERY_PROFILES, EMAIL_TEMPLATE_RUNTIME_FIELDS as RUNTIME_FIELDS,
	type EmailTemplateContent, type EmailTemplateDetail, type EmailTemplateDeliveryProfile,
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
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { createAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { EmailTemplateService } from './email-template.service';
import { EmailTemplateCodeEditorComponent } from './email-template-code-editor.component';
import { mergeTemplateFieldDefinitions, renderEmailTemplatePreview } from './email-template-editor.helpers';
import { MAX_TEMPLATE_FILE_BYTES, parseTemplatePackage, serializeTemplatePackage, validateTemplateHtml } from './email-template-transfer';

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
	public readonly deliveryProfileOptions = [
		{ label: 'Waiting list capacity', value: DELIVERY_PROFILES.waitingListCapacity },
		{ label: 'Registration confirmation', value: DELIVERY_PROFILES.registrationConfirmation },
		{ label: 'Event reminder', value: DELIVERY_PROFILES.eventReminder },
		{ label: 'Registration cancellation', value: DELIVERY_PROFILES.registrationCancellation },
	];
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
	private reviewedContent?: string;
	private savedContent?: string;
	public readonly html = signal('');
	public previewHtml = '';
	public readonly revisions = signal<EmailTemplateRevision[]>([]);
	public readonly currentTemplate = signal<EmailTemplateSummary | undefined>(undefined);
	public readonly selectedRevisionId = signal<string | undefined>(undefined);
	public readonly isCreateMode = signal(true);

	private readonly builder = inject(NonNullableFormBuilder);
	public readonly testEmailForm = this.builder.group({
		recipientEmail: ['', [Validators.required, Validators.email]],
	});
	public readonly fieldMappings = new UntypedFormArray([]);
	public readonly form: UntypedFormGroup = this.builder.group({
		language: ['en', Validators.required],
		textPart: '',
		seasonalReviewRequired: false,
		seasonalDetailsReviewed: false,
		key: ['', [Validators.required, Validators.pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)]],
		deliveryProfile: [DELIVERY_PROFILES.registrationConfirmation, Validators.required],
		displayName: ['', Validators.required],
		description: '',
		awsTemplateName: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9_-]{1,64}$/)]],
		subjectPart: ['', Validators.required],
		notes: '',
		fieldMappings: this.fieldMappings,
	});

	constructor() {
		addIcons({ cloudUploadOutline, documentTextOutline, mailOutline, refreshOutline, saveOutline, trashOutline });
	}

	public async ionViewWillEnter(): Promise<void> {
		const incoming = this.router.getCurrentNavigation()?.extras.state?.['emailTemplateDraft'] ??
			window.history.state?.['emailTemplateDraft'];
		if (!incoming) return this.loadTemplate();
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
		const deliveryProfile = this.form.controls['deliveryProfile']
			.value as EmailTemplateDeliveryProfile;

		return RUNTIME_FIELDS[deliveryProfile] ?? [];
	}

	public onDeliveryProfileChanged(): void {
		const allowedFields = this.availableRuntimeFields();
		const firstAllowedField = allowedFields[0] ?? 'firstName';
		const normalizedFields = this.fieldDefinitions().map((field) => ({
			...field,
			mapping: this.normalizeFieldMapping(
				field.mapping,
				field.name,
				allowedFields,
				firstAllowedField,
			),
		}));

		this.setFieldMappings(normalizedFields);
		this.refreshPreview();
	}

	protected mappingChanged(): void {
		this.invalidateReview();
		this.refreshPreview();
	}

	public onSubjectChanged(): void {
		this.invalidateReview();
		this.reconcileFieldMappings();
	}

	public async loadRevision(revision: EmailTemplateRevision): Promise<void> {
		const key = this.form.controls['key'].value;
		if (!key) return;
		await this.run('Loading revision…', 'Could not load that revision.', async () => {
			const result = await this.emailTemplateService.getEmailTemplateRevision({ key, revisionId: revision.id });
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
		this.previewHtml = renderEmailTemplatePreview(this.html(), this.fieldDefinitions());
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
		const confirmation = await createAdminAlert(this.alerts, () => ({
			header: 'Publish and activate template?',
			subHeader: this.language.text('{{v0}} · {{v1}}', {
				v0: this.language.text(profile), v1: this.language.text(locale),
			}),
			message: this.language.text(
				'Publishing makes this template active for all {{v0}} messages in {{v1}}. It replaces the template currently used for those messages.{{v2}}',
				{ v0: this.language.text(profile.toLowerCase()), v1: this.language.text(locale), v2: this.language.text(fallbackNotice) },
			),
			buttons: [
				{ text: 'Cancel', role: 'cancel' },
				{ text: 'Publish and activate', role: 'confirm' },
			],
		}));
		await confirmation.present();
		if ((await confirmation.onDidDismiss()).role !== 'confirm') return;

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
		const key = this.form.controls['key'].value;
		if (!key || this.isCreateMode()) {
			return;
		}

		const confirmation = await createAdminAlert(this.alerts, () => ({
			header: 'Delete email template?',
			message: this.language.text(
				'Delete {{v0}} and all of its saved revisions? This cannot be undone.',
				{ v0: key },
			),
			buttons: [
				{ text: 'Cancel', role: 'cancel' },
				{ text: 'Delete', role: 'destructive' },
			],
		}));
		await confirmation.present();
		const result = await confirmation.onDidDismiss();
		if (result.role !== 'destructive') {
			return;
		}

		await this.presentLoading('Deleting template…');
		try {
			await this.emailTemplateService.deleteEmailTemplate(key);
			await this.dismissLoading();
			const alert = await createAdminAlert(this.alerts, () => ({
				header: 'Deleted',
				message: this.language.text('{{v0}} was deleted.', { v0: key }),
				buttons: ['OK'],
			}));
			await alert.present();
			await alert.onDidDismiss();
			await this.router.navigate(['/admin/email-templates']);
		} catch (error) {
			await this.dismissLoading();
			await this.showError(error, 'Could not delete this template.');
		}
	}

	private async loadTemplate(): Promise<void> {
		const key = this.route.snapshot.paramMap.get('key');
		if (!key) {
			this.beginDraft();
			this.form.reset();
			this.testEmailForm.reset();
			this.html.set('');
			this.fieldMappings.clear();
			this.refreshPreview();
			return;
		}
		await this.run('Loading template…', 'Could not load that template.', async () => {
			this.applyTemplateDetail(await this.emailTemplateService.getEmailTemplate(key));
		});
	}

	private beginDraft(): void {
		this.isCreateMode.set(true);
		this.currentTemplate.set(undefined);
		this.revisions.set([]);
		this.selectedRevisionId.set(undefined);
		this.savedContent = undefined;
		this.reviewedContent = undefined;
		this.form.enable();
	}

	private applyTemplateDetail({ template, revisions, currentHtml }: EmailTemplateDetail): void {
		this.currentTemplate.set(template);
		this.revisions.set(revisions);
		this.selectedRevisionId.set(template.currentRevisionId);
		this.form.patchValue({
			key: template.key, language: template.language ?? 'en', deliveryProfile: template.deliveryProfile,
			awsTemplateName: template.awsTemplateName, displayName: template.displayName,
			description: template.description ?? '',
		});
		for (const key of ['key', 'language', 'deliveryProfile', 'awsTemplateName']) {
			this.form.controls[key].disable();
		}
		this.testEmailForm.reset();
		this.applyContent(template, currentHtml ?? '');
		this.isCreateMode.set(false);
	}

	private applyContent(content: EmailTemplateContent, html: string, notes = ''): void {
		this.form.patchValue({
			notes, subjectPart: content.subjectPart, textPart: content.textPart ?? '',
			seasonalReviewRequired: content.seasonalReviewRequired ?? false,
			seasonalDetailsReviewed: content.seasonalDetailsReviewed ?? false,
		});
		this.html.set(html);
		this.setFieldMappings(content.fieldMappings);
		this.reviewedContent = content.seasonalDetailsReviewed ? this.contentSignature() : undefined;
		this.reconcileFieldMappings();
		this.refreshPreview();
		this.savedContent = this.draftSignature();
	}

	public onTextChanged(): void {
		this.onSubjectChanged();
	}

	public confirmSeasonalReview(confirmed: boolean): void {
		this.form.controls['seasonalDetailsReviewed'].setValue(confirmed);
		this.reviewedContent = confirmed ? this.contentSignature() : undefined;
	}
	public hasUnsavedContent(): boolean {
		return this.savedContent !== this.draftSignature();
	}
	private draftSignature(): string {
		return JSON.stringify([this.html(), this.form.getRawValue()]);
	}
	private contentSignature(): string {
		return JSON.stringify([
			this.html(),
			this.form.controls['subjectPart'].value,
			this.form.controls['textPart'].value,
			this.fieldDefinitions(),
		]);
	}
	public invalidateReview(): void {
		this.form.controls['seasonalDetailsReviewed'].setValue(false);
		this.reviewedContent = undefined;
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
				const draft = parseTemplatePackage(content);
				if (await this.confirmImport())
					await this.openImportedDraft(draft);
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
			const response = await fetch(
				'assets/email-templates/2026/' + key + '.json',
			);
			if (!response.ok)
				throw new Error('Could not load the starter template.');
			const draft = parseTemplatePackage(await response.text());
			if (await this.confirmImport()) await this.openImportedDraft(draft);
		} catch (error) {
			await this.showError(error, 'Could not load the starter template.');
		}
		this.changeDetector.markForCheck();
	}
	private async confirmImport(): Promise<boolean> {
		if (
			!this.html() &&
			!this.form.controls['subjectPart'].value &&
			!this.form.dirty
		)
			return true;
		const alert = await createAdminAlert(this.alerts, () => ({
			header: 'Replace editor draft?',
			message:
				'This replaces the current editor content. Saved revisions stay available.',
			buttons: [
				{ text: 'Keep editing', role: 'cancel' },
				{ text: 'Replace draft', role: 'confirm' },
			],
		}));
		await alert.present();
		return (await alert.onDidDismiss()).role === 'confirm';
	}
	private async openImportedDraft(
		draft: SaveEmailTemplateRevisionRequest,
	): Promise<void> {
		// Navigate first so refreshing an imported draft cannot reopen the source record.
		if (this.route.snapshot.paramMap.get('key')) {
			await this.router.navigate(['/admin/email-templates/create'], {
				state: { emailTemplateDraft: draft },
			});
		} else this.applyImportedDraft(draft);
	}
	private applyImportedDraft(draft: SaveEmailTemplateRevisionRequest): void {
		this.beginDraft();
		this.form.patchValue({ ...draft, seasonalDetailsReviewed: false });
		this.html.set(draft.html);
		this.setFieldMappings(draft.fieldMappings);
		this.invalidateReview();
		this.refreshPreview();
		this.changeDetector.markForCheck();
	}
	public exportTemplate(format: 'json' | 'html'): void {
		try {
			const content =
				format === 'json'
					? serializeTemplatePackage(this.buildSavePayload())
					: this.html();
			if (format === 'html') validateTemplateHtml(content);
			const url = URL.createObjectURL(
				new Blob([content], {
					type:
						format === 'json'
							? 'application/json'
							: 'text/html;charset=utf-8',
				}),
			);
			const link = document.createElement('a');
			link.href = url;
			link.download =
				(this.form.controls['key'].value || 'email-template') +
				'.' +
				format;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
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
			html: this.html(), fieldMappings: this.fieldDefinitions(),
		};
	}

	private buildSavePayload(): SaveEmailTemplateRevisionRequest {
		const { key, displayName, description, awsTemplateName, notes } = this.form.getRawValue();
		return { key, displayName, description, awsTemplateName, notes, createOnly: this.isCreateMode(), ...this.content() };
	}

	private fieldDefinitions(): EmailTemplateFieldDefinition[] {
		return this.fieldMappings.getRawValue() as EmailTemplateFieldDefinition[];
	}

	private normalizeFieldMapping(
		mapping: string,
		fieldName: string,
		allowedFields: readonly string[],
		fallbackField: string,
	): string {
		if (allowedFields.includes(mapping)) {
			return mapping;
		}

		if (allowedFields.includes(fieldName)) {
			return fieldName;
		}

		return fallbackField;
	}

	private reconcileFieldMappings(): void {
		const merged = mergeTemplateFieldDefinitions(
			this.html() + '\n' + this.form.controls['textPart'].value,
			this.form.controls['subjectPart'].value,
			this.fieldDefinitions(),
		);
		this.setFieldMappings(merged);
	}

	private setFieldMappings(fields: EmailTemplateFieldDefinition[]): void {
		this.fieldMappings.clear();
		for (const { name, mapping, sampleValue, description } of fields) {
			this.fieldMappings.push(this.builder.group({ name, mapping, sampleValue, description: description ?? '' }));
		}
	}

	private async run(message: string, failure: string, work: () => Promise<void>): Promise<void> {
		await this.presentLoading(message);
		try {
			await work();
		} catch (error) {
			await this.showError(error, failure);
		} finally {
			await this.dismissLoading();
		}
	}

	private syncPreviewFrame(): void {
		if (!this.previewFrame) {
			return;
		}

		this.previewFrame.nativeElement.srcdoc = this.previewHtml;
	}

	private async presentLoading(
		message: string,
	): Promise<HTMLIonLoadingElement> {
		const loading = await this.loadingController.create({
			message,
			translucent: true,
			backdropDismiss: false,
		});
		await loading.present();
		return loading;
	}

	private async dismissLoading(): Promise<void> {
		if (await this.loadingController.getTop()) {
			await this.loadingController.dismiss();
		}
	}

	private async showMessage(
		header: string,
		message: string | (() => string),
	): Promise<void> {
		const alert = await createAdminAlert(this.alerts, () => ({
			header,
			message: typeof message === 'function' ? message() : message,
			buttons: ['OK'],
		}));
		await alert.present();
	}

	private async showError(error: unknown, fallback: string): Promise<void> {
		const err = error as { details?: string; message?: string };
		await this.showMessage(
			'Something went wrong',
			err.details ?? err.message ?? fallback,
		);
	}
}
