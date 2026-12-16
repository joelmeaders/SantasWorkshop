import { AlertController, LoadingController, type ShopAlert, type ShopLoading } from '@santashop/core/ui';
import { Injectable, effect, inject } from '@angular/core';
import { AdminLanguageService } from './admin-language.service';

type AlertOptions = NonNullable<Parameters<AlertController['create']>[0]>;
type LoadingOptions = NonNullable<Parameters<LoadingController['create']>[0]>;
type AlertButtons = NonNullable<AlertOptions['buttons']>;

export function translateButtons(buttons: AlertButtons, translate: (value: string) => string): AlertButtons {
	return buttons.map((button) => typeof button === 'string'
		? translate(button) : { ...button, text: translate(button.text) });
}

/** Update visible overlays in place, without dismissing a dialog or losing its inputs. */
@Injectable({ providedIn: 'root' })
export class OverlayTranslations {
	private readonly active = new Set<() => void>();
	public readonly language = inject(AdminLanguageService);

	constructor() {
		effect(() => {
			this.language.language();
			for (const update of this.active) update();
		});
	}

	public watch(overlay: ShopAlert | ShopLoading, update: () => void): void {
		this.active.add(update);
		void overlay.onDidDismiss().then(() => this.active.delete(update));
	}
}

@Injectable({ providedIn: 'root' })
export class AdminAlertController extends AlertController {
	private readonly translations = inject(OverlayTranslations);

	public override create(options: AlertOptions = {}): Promise<ShopAlert> {
		return this.createReactive(() => options);
	}

	public async createReactive(source: () => AlertOptions): Promise<ShopAlert> {
		const text = (value: string): string => this.translations.language.text(value);
		const label = (value?: string): string | undefined => value ? text(value) : undefined;
		const translate = (): AlertOptions => {
			const options = source();
			return {
				...options,
				header: label(options.header),
				subHeader: label(options.subHeader),
				message: typeof options.message === 'string' ? text(options.message) : options.message,
				buttons: translateButtons(options.buttons ?? [], text),
				inputs: (options.inputs ?? []).map((input) => ({
					...input, label: label(input.label), placeholder: label(input.placeholder),
				})),
			};
		};
		const alert = await super.create(translate());
		this.translations.watch(alert, () => {
			const { header, subHeader, message, buttons, inputs } = translate();
			Object.assign(alert, { header, subHeader, message, buttons: buttons ?? [] });
			alert.inputs = inputs ?? [];
		});
		return alert;
	}
}

export function createAdminAlert(controller: AlertController, source: () => AlertOptions): Promise<ShopAlert> {
	return controller instanceof AdminAlertController ? controller.createReactive(source) : controller.create(source());
}

export async function presentAdminAlert(
	controller: AlertController, source: () => AlertOptions,
): Promise<ShopAlert> {
	const alert = await createAdminAlert(controller, source);
	await alert.present();
	return alert;
}

export function adminMessage(
	controller: AlertController, header: string, message: string | (() => string),
): Promise<ShopAlert> {
	return presentAdminAlert(controller, () => ({
		header, message: typeof message === 'function' ? message() : message, buttons: ['OK'],
	}));
}

export async function confirmAdminAction(
	controller: AlertController, source: () => AlertOptions, accept: string,
	role: 'confirm' | 'destructive' = 'confirm', cancel = 'Cancel',
): Promise<boolean> {
	const alert = await presentAdminAlert(controller, () => ({
		...source(), buttons: [{ text: cancel, role: 'cancel' }, { text: accept, role }],
	}));
	return (await alert.onDidDismiss()).role === role;
}

@Injectable({ providedIn: 'root' })
export class AdminLoadingController extends LoadingController {
	private readonly translations = inject(OverlayTranslations);

	public override async create(options: LoadingOptions = {}): Promise<ShopLoading> {
		const message = (): typeof options.message => typeof options.message === 'string'
			? this.translations.language.text(options.message) : options.message;
		const loading = await super.create({ ...options, message: message() });
		this.translations.watch(loading, () => { loading.message = message(); });
		return loading;
	}
}

export async function withAdminLoading<T>(
	controller: LoadingController, message: string, action: () => Promise<T>,
): Promise<T> {
	const loading = await controller.create({ message });
	await loading.present();
	try {
		return await action();
	} finally {
		if (await controller.getTop()) await controller.dismiss(undefined, undefined, loading.id);
	}
}
