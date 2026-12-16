import { AlertController, LoadingController, type ShopLoading } from '@santashop/core/ui';
import { Injectable, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

interface Confirmation {
	header: string;
	message: string;
	subHeader?: string;
	cancel: string;
	confirm: string;
	emphasize?: 'cancel' | 'confirm';
	backdropDismiss?: boolean;
}

@Injectable({ providedIn: 'root' })
export class CustomerDialogs {
	private readonly loading = inject(LoadingController);
	private readonly alerts = inject(AlertController);
	private readonly translate = inject(TranslateService);

	public async whileLoading<T>(message: string, work: (loader: ShopLoading) => Promise<T>): Promise<T> {
		const loader = await this.loading.create({ message });
		await loader.present();
		try {
			return await work(loader);
		} finally {
			await loader.dismiss().catch(() => false);
		}
	}

	public async confirm(options: Confirmation): Promise<boolean> {
		const { header, message, subHeader, backdropDismiss = true } = options;
		const alert = await this.alerts.create({
			header: this.translate.instant(header),
			message: this.translate.instant(message),
			subHeader,
			backdropDismiss,
			buttons: (['cancel', 'confirm'] as const).map((role) => ({
				role,
				text: this.translate.instant(options[role]),
				cssClass: options.emphasize === role ? 'confirm-delete-button' : undefined,
			})),
		});
		await alert.present();
		return (await alert.onDidDismiss()).role === 'confirm';
	}

	public async notify(header: string, message: string, button = 'OK'): ReturnType<AlertController['create']> {
		const alert = await this.alerts.create({
			header: this.translate.instant(header),
			message: this.translate.instant(message),
			buttons: [button],
		});
		await alert.present();
		return alert;
	}
}
