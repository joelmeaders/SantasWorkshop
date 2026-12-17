import { AccountEntry } from './account-entry';
import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { SubmitOnEnterDirective } from '@santashop/core/customer';
import { config } from '../../config';
import { LanguageToggleComponent } from '../shared/components/language-toggle/language-toggle.component';
import { PasswordToggleDirective } from '../shared/password-toggle.directive';
import { SocialLinksComponent } from '../shared/social-links.component';

@Component({
	providers: [AccountEntry],
	selector: 'app-home',
	templateUrl: 'home.page.html',
	styleUrls: ['home.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		SubmitOnEnterDirective, SocialLinksComponent, PasswordToggleDirective, LanguageToggleComponent, RouterLink, ReactiveFormsModule,
		TranslateModule,
		FieldDirective,
	],
})
export class HomePage {
	protected readonly entry = inject(AccountEntry);
	public readonly environmentName = `${config.name}_${config.label}`;
	public readonly environmentVersion = config.version;
}
