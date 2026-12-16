import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

@Component({
	selector: 'app-social-links',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [TranslateModule],
	styles: ':host { display: contents; }',
	template: `
		<a class="shop-button" href="https://www.facebook.com/denversantaclausshop/" target="_blank" rel="noopener noreferrer"
			data-shape="round" data-fill="solid" data-size="large" data-color="primary">
			<span class="visually-hidden">{{ descriptive() ? ('OPERATIONAL_NOTICE.FACEBOOK' | translate) : 'Facebook' }}</span>
			<svg class="shop-icon" data-slot="icon-only" aria-hidden="true" focusable="false"><use href="assets/icons.svg#logo-facebook" /></svg>
		</a>
		<a class="shop-button" href="https://www.instagram.com/denversantaclausshop/" target="_blank" rel="noopener noreferrer"
			data-shape="round" data-fill="solid" data-size="large" data-color="primary">
			<span class="visually-hidden">{{ descriptive() ? ('OPERATIONAL_NOTICE.INSTAGRAM' | translate) : 'Instagram' }}</span>
			<svg class="shop-icon" data-slot="icon-only" aria-hidden="true" focusable="false"><use href="assets/icons.svg#logo-instagram" /></svg>
		</a>
	`,
})
export class SocialLinksComponent {
	public readonly descriptive = input(false);
}
