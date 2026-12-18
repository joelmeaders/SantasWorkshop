import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { NiceFormErrorPipe, SubmitOnEnterDirective } from '@santashop/core';
import { ContactFieldsComponent } from '../../../shared/contact-fields.component';
import { CredentialFieldsComponent } from '../../../shared/credential-fields.component';
import { PasswordToggleDirective } from '../../../shared/password-toggle.directive';
import { ProfilePageService } from './profile.page.service';

@Component({
	providers: [ProfilePageService],
	selector: 'app-profile',
	templateUrl: './profile.page.html',
	styleUrls: ['./profile.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ContactFieldsComponent, CredentialFieldsComponent, PasswordToggleDirective, SubmitOnEnterDirective,
		RouterLink, ReactiveFormsModule, NiceFormErrorPipe, TranslateModule,
		FieldDirective,
	],
})
export class ProfilePage {
	protected readonly account = inject(ProfilePageService);
	protected readonly passwordFields = [
		{ key: 'oldPassword', label: 'PROFILE.CURRENT_PASSWORD', autocomplete: 'current-password' },
		{ key: 'newPassword', label: 'PROFILE.NEW_PASSWORD', autocomplete: 'new-password' },
	] as const;
}
