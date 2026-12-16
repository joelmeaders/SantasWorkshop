import { ApplicationRef, EnvironmentInjector, Injectable, createComponent, inject, type Type } from '@angular/core';
import { ShopAlert, type AlertOptions } from './alert';
import { ShopLoading, ShopModal, ShopDialog } from './dialog';

/** Body-level dialogs outlive routed pages. Cancel them when the account changes. */
export function dismissSessionOverlays(): void {
	for (const element of Array.from(document.body.children).reverse()) {
		if (element instanceof ShopDialog && !element.keepOnSignOut) void element.dismiss(undefined, 'cancel');
	}
	document.querySelector('shop-toast')?.remove();
}

abstract class DialogController<T extends ShopDialog> {
	protected abstract readonly selector: string;

	public async getTop(): Promise<T | undefined> {
		return Array.from(document.querySelectorAll<T>(this.selector)).at(-1);
	}

	public async dismiss(data?: unknown, role?: string, id?: string): Promise<boolean> {
		const dialog = id ? document.getElementById(id) : await this.getTop();
		if (!dialog?.matches(this.selector)) return false;
		return (dialog as T).dismiss(data, role);
	}
}

@Injectable({ providedIn: 'root' })
export class AlertController extends DialogController<ShopAlert> {
	protected readonly selector = 'shop-alert';

	public async create(options: AlertOptions = {}): Promise<ShopAlert> {
		return Object.assign(new ShopAlert(), options);
	}
}

@Injectable({ providedIn: 'root' })
export class LoadingController extends DialogController<ShopLoading> {
	protected readonly selector = 'shop-loading';

	public async create(options: { message?: string } = {}): Promise<ShopLoading> {
		return Object.assign(new ShopLoading(), options);
	}
}

interface ModalOptions {
	component: Type<unknown>;
	componentProps?: Record<string, unknown>;
	backdropDismiss?: boolean;
	keepOnSignOut?: boolean;
	cssClass?: string;
	id?: string;
	htmlAttributes?: { 'aria-labelledby': string };
	event?: Event;
}

@Injectable({ providedIn: 'root' })
export class ModalController extends DialogController<ShopModal> {
	private readonly app = inject(ApplicationRef);
	private readonly environmentInjector = inject(EnvironmentInjector);
	protected readonly selector: string = 'shop-modal:not(.popover)';

	public async create(options: ModalOptions): Promise<ShopModal> {
		const modal = new ShopModal();
		modal.id = options.id ?? '';
		modal.className = options.cssClass ?? '';
		modal.component = options.component;
		modal.labelId = options.htmlAttributes?.['aria-labelledby'];
		modal.backdropDismiss = options.backdropDismiss ?? true;
		modal.keepOnSignOut = options.keepOnSignOut ?? false;
		if (options.event?.currentTarget instanceof HTMLElement) {
			modal.anchor = options.event.currentTarget.getBoundingClientRect();
			modal.ariaLabel = options.event.currentTarget.ariaLabel ?? options.event.currentTarget.textContent;
		}
		const ref = createComponent(options.component, { environmentInjector: this.environmentInjector });
		for (const [name, value] of Object.entries(options.componentProps ?? {})) ref.setInput(name, value);
		modal.content = ref.location.nativeElement;
		modal.content.classList.add('shop-page');
		this.app.attachView(ref.hostView);
		void modal.onDidDismiss().then(() => ref.destroy());
		ref.changeDetectorRef.detectChanges();
		return modal;
	}
}

@Injectable({ providedIn: 'root' })
export class PopoverController extends ModalController {
	protected override readonly selector = 'shop-modal.popover';

	public override async create(options: ModalOptions): Promise<ShopModal> {
		return super.create({ ...options, cssClass: 'popover' });
	}
}
