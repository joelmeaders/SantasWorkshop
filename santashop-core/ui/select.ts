import { html, LitElement, nothing, type TemplateResult } from 'lit';

let nextId = 0;

export class ShopOption extends HTMLElement {
	private current: unknown;

	public set value(value: unknown) {
		this.current = value;
		this.closest('shop-select')?.requestUpdate();
	}

	public get value(): unknown {
		return this.current;
	}
}

/** Selections stay local until confirmed. Relabeling an open dialog preserves the draft. */
export class ShopSelect extends LitElement {
	public static override properties = {
		label: {},
		placeholder: {},
		okText: {},
		cancelText: {},
		multiple: { type: Boolean },
		disabled: { type: Boolean },
		value: { attribute: false },
		draft: { state: true },
	};

	public label = '';
	public placeholder = '';
	public okText = '';
	public cancelText = '';
	public multiple = false;
	public disabled = false;
	public value: unknown;
	private draft?: unknown[];
	private readonly labelId = 'choice-' + ++nextId;
	private readonly observer = new MutationObserver((records) => {
		if (
			records.some(
				({ target }) =>
					target === this || target.parentElement instanceof ShopOption || target instanceof ShopOption,
			)
		) {
			this.requestUpdate();
		}
	});

	public override connectedCallback(): void {
		super.connectedCallback();
		this.observer.observe(this, { childList: true, characterData: true, subtree: true });
	}

	public override disconnectedCallback(): void {
		this.observer.disconnect();
		super.disconnectedCallback();
	}

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	private get options(): ShopOption[] {
		return Array.from(this.querySelectorAll('shop-option'));
	}

	private get selected(): unknown[] {
		return Array.isArray(this.value) ? this.value : [this.value];
	}

	protected override render(): TemplateResult {
		const options = this.options;
		const selected = options.filter(({ value }) => this.selected.includes(value));
		return html`
			<button
				type="button"
				class="select-trigger"
				aria-haspopup="dialog"
				?disabled=${this.disabled}
				aria-expanded=${!!this.draft}
				@click=${this.open}
				@blur=${this.touch}>
				<span>${this.label}</span>
				<span>${selected.length ? selected.map((item) => item.textContent).join(', ') : this.placeholder}</span>
			</button>
			<dialog
				class="choice-dialog"
				aria-labelledby=${this.labelId}
				@cancel=${this.cancel}
				@input=${(event: Event): void => event.stopPropagation()}
				@click=${(event: MouseEvent): void => {
					if (event.target === event.currentTarget) this.cancel();
				}}>
				${this.draft ? this.renderChoices(options) : nothing}
			</dialog>
		`;
	}

	private renderChoices(options: ShopOption[]): TemplateResult {
		return html`
			<div class="alert-wrapper">
				<header><h2 id=${this.labelId}>${this.label}</h2></header>
				<div class="dialog-choices" role=${this.multiple ? 'group' : 'radiogroup'}
					aria-labelledby=${this.labelId} @keydown=${this.preventFormSubmit}>
					${options.map(({ value, textContent }) => html`
						<label class="dialog-choice">
							<input type=${this.multiple ? 'checkbox' : 'radio'} name=${this.labelId}
								.checked=${this.draft?.includes(value)}
								@change=${(event: Event): void => this.choose(value, (event.target as HTMLInputElement).checked)} />
							${textContent}
						</label>
					`)}
				</div>
				<div class="alert-actions">
					<button type="button" class="alert-button" @click=${this.cancel}>${this.cancelText}</button>
					<button type="button" class="alert-button" @click=${this.confirm}>${this.okText}</button>
				</div>
			</div>
		`;
	}

	private preventFormSubmit(event: KeyboardEvent): void {
		// The choices may be inside an editor form. Only OK commits this draft.
		if (event.key === 'Enter') event.preventDefault();
	}

	private get dialog(): HTMLDialogElement | null {
		return this.querySelector('dialog');
	}

	protected override willUpdate(): void {
		if (this.disabled && this.draft) this.cancel();
	}

	private async open(): Promise<void> {
		this.draft = this.selected;
		await this.updateComplete;
		if (this.isConnected && this.draft) this.dialog?.showModal();
	}

	private choose(value: unknown, checked: boolean): void {
		if (!this.draft) return;
		if (!this.multiple) this.draft = [value];
		else if (checked) this.draft = [...this.draft, value];
		else this.draft = this.draft.filter((item) => item !== value);
	}

	private touch(): void {
		this.dispatchEvent(new Event('blur'));
	}

	private cancel(event?: Event): void {
		event?.preventDefault();
		this.dialog?.close();
		this.draft = undefined;
	}

	private confirm(): void {
		if (!this.draft || this.disabled) return;
		const choices = this.options.filter(({ value }) => this.draft?.includes(value)).map(({ value }) => value);
		this.cancel();
		if (!this.multiple && !choices.length) return;
		this.value = this.multiple ? choices : choices[0];
		this.dispatchEvent(new Event('input'));
		this.dispatchEvent(new CustomEvent('selectionChange', { detail: { value: this.value } }));
	}
}

declare global {
	interface HTMLElementTagNameMap {
		'shop-option': ShopOption;
		'shop-select': ShopSelect;
	}
}
