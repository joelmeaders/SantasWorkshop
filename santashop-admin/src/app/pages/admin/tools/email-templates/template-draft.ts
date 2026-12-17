import { computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type FormControl, type FormGroup, NonNullableFormBuilder, Validators } from '@angular/forms';
import {
	AWS_TEMPLATE_NAME_PATTERN, TEMPLATE_KEY_PATTERN, EMAIL_TEMPLATE_DELIVERY_PROFILES as DELIVERY_PROFILES,
	EMAIL_TEMPLATE_RUNTIME_FIELDS as RUNTIME_FIELDS,
	type CustomerLanguage, type EmailTemplateContent, type EmailTemplateDeliveryProfile, type EmailTemplateFieldDefinition,
	type EmailTemplateSummary, type SaveEmailTemplateRevisionRequest,
} from '@santashop/models';
import { mergeTemplateFieldDefinitions, renderEmailTemplatePreview } from './email-template-editor.helpers';

type MappingGroup = FormGroup<Record<keyof EmailTemplateFieldDefinition, FormControl<string>>>;

export class TemplateDraft {
	private readonly builder = inject(NonNullableFormBuilder);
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
	private readonly snapshot = signal(this.form.getRawValue());
	private readonly saved = signal<string | undefined>(undefined);
	private reviewed?: string;
	public readonly values = this.snapshot.asReadonly();
	public readonly html = signal('');
	public readonly previewHtml = computed(() => renderEmailTemplatePreview(this.html(), this.values().fieldMappings));
	public readonly availableRuntimeFields = computed(() => RUNTIME_FIELDS[this.values().deliveryProfile]);
	public readonly hasUnsavedContent = computed(() => this.saved() !== this.signature());

	constructor() {
		// Revoke approval synchronously, including edits reverted before the next render.
		this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.sync());
	}

	public begin(draft?: SaveEmailTemplateRevisionRequest): void {
		this.saved.set(undefined);
		this.reviewed = undefined;
		this.form.enable({ emitEvent: false });
		this.form.reset({ ...draft, seasonalDetailsReviewed: false }, { emitEvent: false });
		this.html.set(draft?.html ?? '');
		this.setFieldMappings(draft?.fieldMappings ?? []);
		this.snapshot.set(this.form.getRawValue());
	}

	public open(template: EmailTemplateSummary, html: string): void {
		this.form.patchValue({
			key: template.key, language: template.language ?? 'en', deliveryProfile: template.deliveryProfile,
			awsTemplateName: template.awsTemplateName, displayName: template.displayName,
			description: template.description ?? '',
		}, { emitEvent: false });
		for (const key of ['key', 'language', 'deliveryProfile', 'awsTemplateName'] as const) {
			this.form.controls[key].disable({ emitEvent: false });
		}
		this.applyContent(template, html);
	}

	public applyContent(content: EmailTemplateContent, html: string, notes = ''): void {
		this.form.patchValue({
			notes, subjectPart: content.subjectPart, textPart: content.textPart ?? '',
			seasonalReviewRequired: content.seasonalReviewRequired ?? false,
			seasonalDetailsReviewed: content.seasonalDetailsReviewed ?? false,
		}, { emitEvent: false });
		this.html.set(html);
		this.setFieldMappings(content.fieldMappings);
		this.reviewed = content.seasonalDetailsReviewed ? this.contentSignature() : undefined;
		this.reconcileFieldMappings();
		this.snapshot.set(this.form.getRawValue());
		this.saved.set(this.signature());
	}

	public confirmSeasonalReview(confirmed: boolean): void {
		this.reviewed = confirmed ? this.contentSignature() : undefined;
		this.form.controls.seasonalDetailsReviewed.setValue(confirmed);
	}

	public onHtmlChange(html: string): void {
		if (html === this.html()) return;
		this.html.set(html);
		this.sync(true);
	}

	private sync(htmlChanged = false): void {
		const previous = this.values();
		const { deliveryProfile, subjectPart, textPart, fieldMappings } = this.form.getRawValue();
		if (previous.deliveryProfile !== deliveryProfile) {
			const allowed: readonly string[] = RUNTIME_FIELDS[deliveryProfile];
			this.setFieldMappings(fieldMappings.map(field => ({
				...field,
				mapping: [field.mapping, field.name].find(name => allowed.includes(name)) ?? allowed[0] ?? 'firstName',
			})));
		}
		if (htmlChanged || previous.subjectPart !== subjectPart || previous.textPart !== textPart) {
			this.reconcileFieldMappings();
		}
		if (this.reviewed && this.reviewed !== this.contentSignature()) {
			this.reviewed = undefined;
			this.form.controls.seasonalDetailsReviewed.setValue(false, { emitEvent: false });
		}
		this.snapshot.set(this.form.getRawValue());
	}

	private signature(): string {
		return JSON.stringify([this.html(), this.values()]);
	}

	private contentSignature(): string {
		const { deliveryProfile, language, subjectPart, textPart, fieldMappings } = this.form.getRawValue();
		return JSON.stringify([this.html(), deliveryProfile, language, subjectPart, textPart, fieldMappings]);
	}

	public content(): EmailTemplateContent & { html: string } {
		const { language, textPart, seasonalReviewRequired, seasonalDetailsReviewed, deliveryProfile, subjectPart } =
			this.form.getRawValue();
		return {
			language, textPart, seasonalReviewRequired, deliveryProfile, subjectPart,
			seasonalDetailsReviewed: seasonalDetailsReviewed && this.reviewed === this.contentSignature(),
			html: this.html(), fieldMappings: this.fieldMappings.getRawValue(),
		};
	}

	public savePayload(createOnly: boolean): SaveEmailTemplateRevisionRequest {
		const { key, displayName, description, awsTemplateName, notes } = this.form.getRawValue();
		return { key, displayName, description, awsTemplateName, notes, createOnly, ...this.content() };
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
}
