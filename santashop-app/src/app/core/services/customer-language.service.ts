import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AlertController } from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, distinctUntilChanged, firstValueFrom, map } from 'rxjs';
import { AuthService, FunctionsWrapper, readPreference, savePreference } from '@santashop/core/customer';
import {
	COLLECTION_SCHEMA, customerLanguageOrEnglish, isCustomerLanguage,
	type CustomerLanguage, type UpdatePreferredLanguageRequest, type User,
} from '@santashop/models';
import { FIREBASE_FIRESTORE_LITE, FIREBASE_FIRESTORE_LITE_DOCUMENT_READER } from '../tokens/customer-runtime.token';

const languageKey = 'santashop-language';

export function initialLanguage(browser?: string): CustomerLanguage {
	const saved = readPreference(languageKey);
	return isCustomerLanguage(saved) ? saved : customerLanguageOrEnglish(browser);
}

@Injectable({ providedIn: 'root' })
export class CustomerLanguageService {
	private readonly auth = inject(AuthService);
	private readonly functions = inject(FunctionsWrapper);
	private readonly firestore = inject(FIREBASE_FIRESTORE_LITE);
	private readonly profiles = inject(FIREBASE_FIRESTORE_LITE_DOCUMENT_READER);
	private readonly translate = inject(TranslateService);
	private readonly alerts = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);
	private readonly languageSubject = new BehaviorSubject<CustomerLanguage>('en');
	public readonly language$ = this.languageSubject.asObservable();
	private uid?: string;
	private started = false;
	private sequence = 0;
	private saves: Promise<void> = Promise.resolve();

	public initialize(): void {
		if (this.started) return;
		this.started = true;
		this.display(customerLanguageOrEnglish(this.translate.getCurrentLang()));
		this.auth.currentUser$.pipe(
			map((user) => user?.uid), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef),
		).subscribe((uid) => {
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
		this.languageSubject.next(language);
	}

	private async apply(language: CustomerLanguage, sequence: number): Promise<void> {
		await firstValueFrom(this.translate.use(language));
		if (sequence !== this.sequence) return;
		savePreference(languageKey, language);
		this.display(language);
	}

	private async restore(uid: string, sequence: number): Promise<void> {
		try {
			const snapshot = await this.profiles.getDocument(this.firestore, COLLECTION_SCHEMA.users, uid);
			if (sequence !== this.sequence) return;
			const profile = snapshot.data() as User | undefined;
			if (isCustomerLanguage(profile?.preferredLanguage)) await this.apply(profile.preferredLanguage, sequence);
			else await this.save(this.languageSubject.value, sequence);
		} catch {
			await this.showSaveError(this.languageSubject.value, sequence);
		}
	}

	// Account changes and newer choices invalidate both queued saves and retries.
	private save(preferredLanguage: CustomerLanguage, sequence: number): Promise<void> {
		this.saves = this.saves.then(async () => {
			if (sequence !== this.sequence || this.destroyRef.destroyed) return;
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
		if (sequence !== this.sequence || this.destroyRef.destroyed) return;
		const alert = await this.alerts.create({
			header: this.translate.instant('LANGUAGE.SAVE_ERROR_TITLE'),
			message: this.translate.instant('LANGUAGE.SAVE_ERROR'),
			buttons: [
				{ text: this.translate.instant('LANGUAGE.DISMISS'), role: 'cancel' },
				{ text: this.translate.instant('LANGUAGE.RETRY'), handler: (): void => { void this.save(language, sequence); } },
			],
		});
		if (sequence === this.sequence && !this.destroyRef.destroyed) await alert.present();
	}
}
