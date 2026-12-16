import { html, LitElement, nothing, type TemplateResult } from 'lit';

export interface DialogResult<T> {
	data?: T;
	role?: string;
}

let nextId = 0;

/** Use native modal focus, keyboard dismissal and inert background, including nested dialogs. */
export abstract class ShopDialog extends LitElement {
	public backdropDismiss = true;
	public keepOnSignOut = false;
	protected readonly dialogId = 'dialog-' + ++nextId;
	private resolve!: (result: DialogResult<unknown>) => void;
	private readonly result = new Promise<DialogResult<unknown>>((resolve) => {
		this.resolve = resolve;
	});
	private closed = false;

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	protected get dialog(): HTMLDialogElement | null {
		return this.querySelector('dialog');
	}

	public async present(): Promise<void> {
		if (this.closed || this.isConnected) return;
		this.id ||= this.dialogId;
		document.body.append(this);
		await this.updateComplete;
		if (!this.closed) this.dialog?.showModal();
	}

	public async dismiss(data?: unknown, role?: string): Promise<boolean> {
		if (this.closed) return false;
		this.closed = true;
		this.dialog?.close();
		this.remove();
		this.resolve({ data, role });
		return true;
	}

	public onDidDismiss<T = unknown>(): Promise<DialogResult<T>> {
		return this.result as Promise<DialogResult<T>>;
	}

	protected cancel(event: Event): void {
		event.preventDefault();
		if (this.backdropDismiss) void this.dismiss(undefined, 'cancel');
	}

	protected frame(content: TemplateResult, labelId?: string, descriptionId?: string): TemplateResult {
		return html`
			<dialog
				role=${this.localName === 'shop-alert' ? 'alertdialog' : nothing}
				aria-label=${this.ariaLabel ?? nothing}
				aria-labelledby=${labelId ?? nothing}
				aria-describedby=${descriptionId ?? nothing}
				@cancel=${this.cancel}
				@click=${(event: MouseEvent): void => {
					if (event.target === event.currentTarget) this.cancel(event);
				}}>
				${content}
			</dialog>
		`;
	}
}

export class ShopModal extends ShopDialog {
	public component?: unknown;
	public content!: HTMLElement;
	public labelId?: string;
	public anchor?: DOMRect;

	protected override render(): TemplateResult {
		return this.frame(
			html`
				${this.content}
			`,
			this.labelId,
		);
	}

	protected override firstUpdated(): void {
		const dialog = this.dialog;
		if (!dialog) return;
		const heading = this.content.querySelector('.shop-title, h1, h2');
		if (!this.labelId && heading) {
			heading.id ||= this.dialogId + '-heading';
			dialog.setAttribute('aria-labelledby', heading.id);
		}
		if (this.anchor) {
			dialog.style.setProperty('--anchor-right', Math.max(8, innerWidth - this.anchor.right) + 'px');
			dialog.style.setProperty('--anchor-top', this.anchor.bottom + 'px');
		}
	}
}

export class ShopLoading extends ShopDialog {
	public static override properties = { message: {} };
	public message?: string;

	constructor() {
		super();
		this.backdropDismiss = false;
	}

	protected override render(): TemplateResult {
		return this.frame(
			html`
				<div class="loading-panel" role="status">
					<span class="shop-spinner" aria-hidden="true"></span>
					<span id=${this.dialogId + '-status'}>${this.message}</span>
				</div>
			`,
			this.dialogId + '-status',
		);
	}
}
