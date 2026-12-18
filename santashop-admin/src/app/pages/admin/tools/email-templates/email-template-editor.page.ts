import { TemplateEditor } from './template-editor';
import { FieldDirective } from '@santashop/core/ui';
import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { EmailTemplateCodeEditorComponent } from './email-template-code-editor.component';

@Component({
	providers: [TemplateEditor],
	selector: 'admin-email-template-editor',
	templateUrl: './email-template-editor.page.html',
	styleUrls: ['./email-template-editor.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, ReactiveFormsModule, EmailTemplateCodeEditorComponent,
		FieldDirective, SelectDirective, OptionDirective,
	],
})
export class EmailTemplateEditorPage {
	public readonly editor = inject(TemplateEditor);

	public readonly pageTitle = 'Email Template Editor';
	public readonly subjectPlaceholder =
		"Here's your ticket for {{eventName}}!";
	public readonly firstNameExample = '{{firstName}}';
	protected readonly metadataFields = [
		{ name: 'displayName', label: 'Display name', placeholder: 'Registration Confirmation' },
		{ name: 'awsTemplateName', label: 'AWS SES template name', placeholder: 'dscs-registration-confirmation-v1' },
	];

	private readonly previewFrame = viewChild<ElementRef<HTMLIFrameElement>>('previewFrame');

	constructor() {
		void this.editor.loadEditor();
		effect(() => this.refreshPreview());
	}

	protected refreshPreview(): void {
		const frame = this.previewFrame();
		if (frame) frame.nativeElement.srcdoc = this.editor.draft.previewHtml();
	}

	protected importFile(input: HTMLInputElement): void {
		const file = input.files?.[0];
		input.value = '';
		if (file) void this.editor.importFile(file);
	}
}
