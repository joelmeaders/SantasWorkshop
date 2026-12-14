import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { logoFacebook, logoInstagram } from 'ionicons/icons';

@Component({
	selector: 'app-social-links',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [IonButton, IonIcon, TranslateModule],
	styles: ':host { display: contents; }',
	template: `
		<ion-button href="https://www.facebook.com/denversantaclausshop/" target="_blank" rel="noopener noreferrer"
			shape="round" fill="solid" size="large" color="primary">
			<span class="visually-hidden">{{ descriptive() ? ('OPERATIONAL_NOTICE.FACEBOOK' | translate) : 'Facebook' }}</span>
			<ion-icon name="logo-facebook" slot="icon-only" aria-hidden="true" />
		</ion-button>
		<ion-button href="https://www.instagram.com/denversantaclausshop/" target="_blank" rel="noopener noreferrer"
			shape="round" fill="solid" size="large" color="primary">
			<span class="visually-hidden">{{ descriptive() ? ('OPERATIONAL_NOTICE.INSTAGRAM' | translate) : 'Instagram' }}</span>
			<ion-icon name="logo-instagram" slot="icon-only" aria-hidden="true" />
		</ion-button>
	`,
})
export class SocialLinksComponent {
	public readonly descriptive = input(false);

	constructor() {
		addIcons({ logoFacebook, logoInstagram });
	}
}
