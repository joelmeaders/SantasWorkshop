import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { NiceFormErrorPipe } from '@santashop/core/customer';
import { SignUpPageService } from './sign-up.page.service';
import { RouterLink } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { LanguageToggleComponent } from '../../shared/components/language-toggle/language-toggle.component';

import { ContactFieldsComponent } from '../../shared/contact-fields.component';
import { CredentialFieldsComponent } from '../../shared/credential-fields.component';

@Component({
	selector: 'app-sign-up',
	templateUrl: './sign-up.page.html',
	styleUrls: ['./sign-up.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [SignUpPageService],
	imports: [
		ContactFieldsComponent, CredentialFieldsComponent, RouterLink, ReactiveFormsModule, TranslateModule,
		NiceFormErrorPipe,
		LanguageToggleComponent,
	],
})
export class SignUpPage {
	protected readonly signup = inject(SignUpPageService);
}
