import { Injectable } from '@angular/core';
import { html, LitElement, type TemplateResult } from 'lit';

export class ShopToast extends LitElement {
	public static override properties = { message: {}, color: { attribute: 'data-color', reflect: true } };
	public message = '';
	public color = 'success';
	public duration = 0;
	private timer?: number;
	private startY = 0;

	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	public async present(): Promise<void> {
		this.setAttribute('role', this.color === 'success' ? 'status' : 'alert');
		// A failed edit keeps the modal open, making the rest of the document inert.
		const editor = this.color === 'danger' && document.querySelector('dialog:modal');
		(editor || document.body).append(this);
		await this.updateComplete;
		this.timer = window.setTimeout(() => this.remove(), this.duration);
	}

	public override disconnectedCallback(): void {
		window.clearTimeout(this.timer);
		super.disconnectedCallback();
	}

	protected override render(): TemplateResult {
		return html`
			<div
				@touchstart=${(e: TouchEvent): void => {
					this.startY = e.touches[0].clientY;
				}}
				@touchend=${(e: TouchEvent): void => {
					if (Math.abs(this.startY - e.changedTouches[0].clientY) > 32) this.remove();
				}}>
				${this.message}
			</div>
		`;
	}
}

@Injectable({ providedIn: 'root' })
export class ToastController {
	public async create(options: { id: string; message: string; color: string; duration: number }): Promise<ShopToast> {
		return Object.assign(new ShopToast(), options);
	}

	public async dismiss(id: string): Promise<void> {
		document.getElementById(id)?.closest('shop-toast')?.remove();
	}
}
