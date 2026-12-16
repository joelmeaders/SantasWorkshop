import { inject } from '@angular/core';
import {
	ModalController, IonContent, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon,
} from '@ionic/angular/standalone';
import { ScrollRegionDirective } from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { closeCircle } from 'ionicons/icons';

export const legalModalImports = [
	IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, ScrollRegionDirective, TranslateModule,
];

export abstract class LegalModal {
	private readonly modalController = inject(ModalController);

	constructor() {
		addIcons({ closeCircle });
	}

	public onDismiss(): void {
		void this.modalController.dismiss();
	}
}
