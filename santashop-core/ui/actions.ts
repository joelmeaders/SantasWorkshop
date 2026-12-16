import { css, html, LitElement, type TemplateResult } from 'lit';

/** A disclosure with an optional swipe shortcut. The actions are real buttons. */
export class ShopActions extends LitElement {
	public static override properties = { expanded: { type: Boolean, reflect: true } };
	public static override styles = css`
		:host(:not([expanded])) ::slotted(:not([slot='summary'])) {
			display: none !important;
		}
	`;
	private expanded = false;
	private start?: Touch;

	protected override render(): TemplateResult {
		return html`
			<div
				@touchstart=${(event: TouchEvent): void => {
					this.start = event.touches[0];
				}}
				@touchend=${this.swipe}
				@keydown=${this.onKey}>
				<slot name="summary" @click=${(): void => this.toggle(!this.expanded)}></slot>
				<slot></slot>
			</div>
		`;
	}

	protected override updated(): void {
		this.querySelector('button')?.setAttribute('aria-expanded', String(this.expanded));
	}

	private toggle(show: boolean): void {
		if (!this.querySelector('button')?.disabled) this.expanded = show;
	}

	private onKey(event: KeyboardEvent): void {
		if (event.key !== 'Escape' || !this.expanded) return;
		event.preventDefault();
		this.querySelector('button')?.focus();
		this.toggle(false);
	}

	private swipe(event: TouchEvent): void {
		if (!this.start) return;
		const { clientX, clientY } = event.changedTouches[0];
		const dx = clientX - this.start.clientX;
		if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(clientY - this.start.clientY)) this.toggle(dx < 0);
		this.start = undefined;
	}
}
