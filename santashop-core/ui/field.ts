import { html, LitElement, nothing, type TemplateResult } from 'lit';

let fieldId = 0;

/** Keep the real input, its label, and any existing help text in the same accessible tree. */
export class ShopField extends LitElement {
	public static override properties = { label: {}, error: {}, required: { type: Boolean } };
	public label = '';
	public error?: string;
	public required = false;
	private readonly inputId = 'field-' + ++fieldId;
	private readonly errorId = this.inputId + '-error';
	private control!: HTMLInputElement | HTMLTextAreaElement;

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	protected override willUpdate(): void {
		const control = this.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
		if (!control) throw new Error('A shop-field needs an input or textarea.');
		this.control = control;
		control.id ||= this.inputId;
		control.ariaRequired = this.required && !control.required ? 'true' : null;
		const previous = control.getAttribute('aria-describedby')?.split(' ') ?? [];
		const descriptions = previous.filter((id) => id !== this.errorId);
		if (this.error) descriptions.push(this.errorId);
		if (descriptions.length) control.setAttribute('aria-describedby', descriptions.join(' '));
		else control.removeAttribute('aria-describedby');
		control.ariaInvalid = this.error == null ? null : 'true';
	}

	protected override render(): TemplateResult {
		return html`
			<label for=${this.control.id}>
				${this.label}${this.control.required ? html`<strong class="required-mark" aria-hidden="true">*</strong>` : nothing}
			</label>
			<span class="field-error" aria-live="polite" id=${this.errorId}>${this.error}</span>
		`;
	}
}
