import { html, nothing, type TemplateResult } from 'lit';
import { ShopDialog } from './dialog';

interface AlertInput {
	type: 'text' | 'password' | 'radio';
	name?: string;
	label?: string;
	placeholder?: string;
	value?: string;
	attributes?: { minlength?: number; maxlength?: number; autocomplete?: string };
}

interface AlertButton {
	text: string;
	role?: string;
	cssClass?: string;
	handler?(values: Record<string, string> | string | undefined): void | boolean | Promise<void | boolean>;
}

export interface AlertOptions {
	header?: string;
	subHeader?: string;
	message?: string;
	buttons?: (string | AlertButton)[];
	inputs?: AlertInput[];
	backdropDismiss?: boolean;
	keepOnSignOut?: boolean;
}

export class ShopAlert extends ShopDialog {
	public static override properties = {
		header: {},
		subHeader: {},
		message: {},
		buttons: { attribute: false },
		inputs: { attribute: false },
		pending: { state: true },
	};

	public header?: string;
	public subHeader?: string;
	public message?: string;
	public buttons: (string | AlertButton)[] = [];
	public inputs: AlertInput[] = [];
	private pending = false;

	protected override render(): TemplateResult {
		const title = this.dialogId + '-title';
		const description = this.dialogId + '-message';
		const actions = this.buttons.map((button) => (typeof button === 'string' ? { text: button } : button));
		const submit = this.inputs.length ? actions.find((button) => button.role !== 'cancel') : undefined;
		return this.frame(
			html`
				<form
					class="alert-wrapper"
					novalidate
					@submit=${(event: SubmitEvent): void => {
						event.preventDefault();
						if (submit) void this.choose(submit);
					}}>
					<header tabindex=${this.header && !this.inputs.length && actions.length === 1 ? -1 : nothing}>
						<h2 id=${title}>${this.header}</h2>
						${this.subHeader ? html`<p>${this.subHeader}</p>` : nothing}
					</header>
					<div class="alert-message" id=${description} aria-live="polite">${this.message}</div>
					${this.inputs.map((input, index) => this.field(input, index))}
					<div class="alert-actions">
						${actions.map(
							(button) => html`
								<button
									type=${button === submit ? 'submit' : 'button'}
									class=${'alert-button ' + (button.cssClass ?? '')}
									data-role=${button.role ?? nothing}
									?disabled=${this.pending}
									@click=${button === submit ? nothing : (): void => void this.choose(button)}>
									${button.text}
								</button>
							`,
						)}
					</div>
				</form>
			`,
			this.header ? title : description,
			this.header ? description : undefined,
		);
	}

	protected override cancel(event: Event): void {
		if (this.pending) event.preventDefault();
		else super.cancel(event);
	}

	private field(input: AlertInput, index: number): TemplateResult {
		if (input.type === 'radio') {
			return html`
				<label class="dialog-choice">
					<input type="radio" name="choice" value=${input.value} />
					${input.label}
				</label>
			`;
		}
		const attributes = input.attributes;
		return html`
			<input
				class="alert-input"
				type=${input.type}
				name=${input.name ?? index}
				placeholder=${input.placeholder ?? nothing}
				aria-label=${input.label ?? input.placeholder ?? nothing}
				autocomplete=${attributes?.autocomplete ?? nothing}
				minlength=${attributes?.minlength ?? nothing}
				maxlength=${attributes?.maxlength ?? nothing} />
		`;
	}

	private async choose(button: AlertButton): Promise<void> {
		if (this.pending) return;
		const form = this.querySelector('form');
		if (!form) return;
		const entries = new FormData(form);
		const values =
			this.inputs[0]?.type === 'radio'
				? entries.get('choice')?.toString()
				: (Object.fromEntries(entries) as Record<string, string>);
		this.pending = true;
		try {
			if ((await button.handler?.(values)) !== false) {
				await this.dismiss({ values }, button.role);
			} else {
				form.querySelector('input')?.focus();
			}
		} finally {
			this.pending = false;
		}
	}
}
