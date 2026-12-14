import { OverlayTranslations, translateButtons, updateAlertInputLabels } from './admin-overlays';
import { DestroyRef, Injectable, inject } from '@angular/core';

/** Ionic select creates its own alerts without Angular's AlertController. */
@Injectable({ providedIn: 'root' })
export class AdminSelectLanguageService {
	constructor() {
		const translations = inject(OverlayTranslations);
		const { language } = translations;
		const onPresent = (event: Event): void => {
			const alert = event.target as HTMLIonAlertElement;
			if (alert.tagName !== 'ION-ALERT' || !alert.classList.contains('select-alert')) return;
			const header = language.source(alert.header ?? '');
			const buttons = translateButtons(alert.buttons, (text) => language.source(text));
			const labels = alert.inputs.map((input) => language.source(input.label ?? ''));
			translations.watch(alert, () => {
				alert.header = language.text(header);
				alert.buttons = translateButtons(buttons, (text) => language.text(text));
				updateAlertInputLabels(alert, labels.map((label) => ({ label: language.text(label) })));
			});
		};
		document.addEventListener('ionAlertWillPresent', onPresent);
		inject(DestroyRef).onDestroy(() => document.removeEventListener('ionAlertWillPresent', onPresent));
	}
}
