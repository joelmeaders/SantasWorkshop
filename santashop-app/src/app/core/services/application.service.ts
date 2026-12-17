import { DestroyRef, effect, Injectable, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { AnalyticsWrapper, AppStateService } from '@santashop/core/customer';
import { AlertController, ModalController, type ShopAlert, type ShopModal } from '@santashop/core/ui';
import { firstValueFrom } from 'rxjs';
import { CustomerLanguageService, initialLanguage } from './customer-language.service';
import {
	OperationalNoticeComponent, type OperationalNoticeMode,
} from '../../features/operational-notice/operational-notice.component';

@Injectable({ providedIn: 'root' })
export class ApplicationService {
	private readonly modals = inject(ModalController);
	private readonly alerts = inject(AlertController);
	private readonly language = inject(CustomerLanguageService);
	private readonly translate = inject(TranslateService);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly settings = inject(AppStateService);
	private readonly destroyRef = inject(DestroyRef);
	private readonly ready = signal(false);
	private active?: { mode: OperationalNoticeMode; modal: ShopModal };
	private alert?: ShopAlert;

	constructor() {
		// Each dialog must finish opening before a newer setting can dismiss it.
		let notices = Promise.resolve();
		effect(() => {
			const mode = this.settings.operationalNotice();
			notices = notices.then(() => this.openModal(mode))
				.catch((error: unknown) => console.error('Operational notice could not update.', error));
		});
		let messages = Promise.resolve();
		effect(() => {
			if (!this.ready()) return;
			const alert = this.settings.globalAlert();
			const english = this.translate.getCurrentLang() === 'en';
			const message = alert?.displayAlert ? {
				title: english ? alert.titleEn : alert.titleEs,
				message: english ? alert.messageEn : alert.messageEs,
			} : undefined;
			messages = messages.then(() => this.showGlobalMessage(message))
				.catch((error: unknown) => console.error('Global alert could not update.', error));
		});
	}

	public async initialize(): Promise<void> {
		this.translate.addLangs(['en', 'es']);
		this.translate.setFallbackLang('en');
		const value = initialLanguage(this.translate.getBrowserLang());
		await firstValueFrom(this.translate.use(value));
		if (this.destroyRef.destroyed) return;
		this.language.initialize();
		this.analytics.logEventWithParams('default_language', { value });
		this.ready.set(true);
	}

	private async showGlobalMessage(message?: { title: string; message: string }): Promise<void> {
		await this.alert?.dismiss();
		this.alert = undefined;
		if (!message || this.destroyRef.destroyed) return;
		this.alert = await this.alerts.create({
			header: message.title, keepOnSignOut: true, message: message.message,
			buttons: [this.translate.instant('LANGUAGE.DISMISS')],
		});
		await this.alert.present();
	}

	private async openModal(mode?: OperationalNoticeMode): Promise<void> {
		if (this.active?.mode === mode) return;
		await this.closeExistingModals();
		if (!mode || this.destroyRef.destroyed) return;

		const modal = await this.modals.create({
			component: OperationalNoticeComponent,
			componentProps: { mode },
			backdropDismiss: false,
			keepOnSignOut: true,
			cssClass: 'disabled-backdrop',
		});
		await modal.present();
		this.active = { mode, modal };
	}

	private async closeExistingModals(): Promise<void> {
		// Another dialog can cover our notice. Dismiss only the notice we own or inherited.
		const owned = this.active?.modal;
		const modal = owned ?? await this.modals.getTop();
		if (modal && (owned || modal.component === OperationalNoticeComponent)) await modal.dismiss();
		this.active = undefined;
	}
}
