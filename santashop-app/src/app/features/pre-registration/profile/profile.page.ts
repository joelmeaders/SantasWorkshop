import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
	IonButton, IonCol, IonContent, IonGrid, IonIcon, IonInput, IonItem, IonLabel, IonList, IonRow,
} from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { NiceFormErrorPipe, SubmitOnEnterDirective } from '@santashop/core';
import { addIcons } from 'ionicons';
import { arrowBackSharp } from 'ionicons/icons';
import { ContactFieldsComponent } from '../../../shared/contact-fields.component';
import { CredentialFieldsComponent } from '../../../shared/credential-fields.component';
import { PasswordToggleDirective } from '../../../shared/password-toggle.directive';
import { ProfilePageService } from './profile.page.service';

@Component({
	selector: 'app-profile',
	templateUrl: './profile.page.html',
	styleUrls: ['./profile.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ContactFieldsComponent, CredentialFieldsComponent, PasswordToggleDirective, SubmitOnEnterDirective,
		RouterLink, ReactiveFormsModule, NiceFormErrorPipe, TranslateModule,
		IonContent, IonGrid, IonRow, IonCol, IonButton, IonIcon, IonLabel, IonItem, IonList, IonInput,
	],
})
export class ProfilePage {
	private readonly account = inject(ProfilePageService);
	public readonly userProfile = toSignal(this.account.userProfile$);
	protected readonly saving = this.account.saving;
	protected readonly recoveringEmail = this.account.recoveringEmail;
	public readonly updateProfile = (): Promise<void> => this.account.updatePublicProfile();
	public readonly changeEmailAddress = (): Promise<void> => this.account.changeEmailAddress();
	public readonly changePassword = (): Promise<void> => this.account.changePassword();

	protected readonly panels = [
		{ key: 'info', title: 'PROFILE.CHANGE_INFO', form: this.account.profileForm, save: this.updateProfile },
		{ key: 'email', title: 'PROFILE.CHANGE_EMAIL', form: this.account.changeEmailForm, save: this.changeEmailAddress },
		{ key: 'password', title: 'PROFILE.CHANGE_PASSWORD', form: this.account.changePasswordForm, save: this.changePassword },
	] as const;
	protected readonly passwordFields = [
		{ key: 'oldPassword', label: 'PROFILE.CURRENT_PASSWORD', autocomplete: 'current-password' },
		{ key: 'newPassword', label: 'PROFILE.NEW_PASSWORD', autocomplete: 'new-password' },
	] as const;

	constructor() {
		addIcons({ arrowBackSharp });
	}
}
