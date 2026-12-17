import { AlertController } from '@santashop/core/ui';
import { Injector, DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { AuthService, FunctionsWrapper, readPreference, savePreference } from '@santashop/core/customer';
import {
	customerLanguageOrEnglish, isCustomerLanguage,
	type CustomerLanguage, type UpdatePreferredLanguageRequest,
} from '@santashop/models';

const languageKey = 'santashop-language';

export function initialLanguage(browser?: string): CustomerLanguage {
	const saved = readPreference(languageKey);
	return isCustomerLanguage(saved) ? saved : customerLanguageOrEnglish(browser);
}

@Injectable({ providedIn: 'root' })
export class CustomerLanguageService {
	private readonly auth = inject(AuthService);
	private readonly functions = inject(FunctionsWrapper);
	private readonly injector = inject(Injector);
	private readonly translate = inject(TranslateService);
	private readonly alerts = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);
	private readonly selection = signal<CustomerLanguage>('en');
	public readonly language = this.selection.asReadonly();
	private uid: string | null = null;
	private started = false;
	private sequence = 0;
	private saves: Promise<void> = Promise.resolve();

	public initialize(): void {
		if (this.started) return;
		this.started = true;
		this.display(customerLanguageOrEnglish(this.translate.getCurrentLang()));
		this.auth.uid$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((uid) => {
			this.uid = uid;
			const sequence = ++this.sequence;
			if (uid) void this.restore(uid, sequence);
		});
	}

	public async setLanguage(language: CustomerLanguage): Promise<void> {
		const sequence = ++this.sequence;
		await this.apply(language, sequence);
		if (this.uid) await this.save(language, sequence);
	}

	private display(language: CustomerLanguage): void {
		document.documentElement.lang = language;
		this.selection.set(language);
	}

	private async apply(language: CustomerLanguage, sequence: number): Promise<void> {
		await firstValueFrom(this.translate.use(language));
		if (this.stale(sequence)) return;
		savePreference(languageKey, language);
		this.display(language);
	}

	private async restore(uid: string, sequence: number): Promise<void> {
		try {
			const { CustomerDatabase } = await import('./customer-database');
			if (this.stale(sequence)) return;
			const preferred = await this.injector.get(CustomerDatabase).preferredLanguage(uid);
			if (this.stale(sequence)) return;
			if (isCustomerLanguage(preferred)) await this.apply(preferred, sequence);
			else await this.save(this.language(), sequence);
		} catch {
			await this.showSaveError(this.language(), sequence);
		}
	}

	private stale(sequence: number): boolean {
		return sequence !== this.sequence || this.destroyRef.destroyed;
	}

	// Account changes and newer choices invalidate both queued saves and retries.
	private save(preferredLanguage: CustomerLanguage, sequence: number): Promise<void> {
		this.saves = this.saves.then(async () => {
			if (this.stale(sequence)) return;
			try {
				const update = this.functions.callableWrapper<UpdatePreferredLanguageRequest, void>('updatePreferredLanguage');
				await update({ preferredLanguage });
			} catch {
				await this.showSaveError(preferredLanguage, sequence);
			}
		});
		return this.saves;
	}

	private async showSaveError(language: CustomerLanguage, sequence: number): Promise<void> {
		if (this.stale(sequence)) return;
		const alert = await this.alerts.create({
			header: this.translate.instant('LANGUAGE.SAVE_ERROR_TITLE'),
			message: this.translate.instant('LANGUAGE.SAVE_ERROR'),
			buttons: [
				{ text: this.translate.instant('LANGUAGE.DISMISS'), role: 'cancel' },
				{ text: this.translate.instant('LANGUAGE.RETRY'), handler: (): void => { void this.save(language, sequence); } },
			],
		});
		if (!this.stale(sequence)) await alert.present();
	}
}
