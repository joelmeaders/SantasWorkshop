import { CustomerMenu } from './customer-menu';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { LanguageToggleComponent } from '../language-toggle/language-toggle.component';

@Component({
	providers: [CustomerMenu],
	selector: 'app-public-menu',
	templateUrl: './public-menu.component.html',
	styleUrls: ['./public-menu.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [LanguageToggleComponent, TranslateModule],
})
export class PublicMenuComponent {
	protected readonly menu = inject(CustomerMenu);
}
