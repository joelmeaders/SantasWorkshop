import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ProfilePageService } from './profile.page.service';

import { RouterLink } from '@angular/router';
import { ReactiveFormsModule } from '@angular/forms';
import { NiceFormErrorPipe } from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { arrowBackSharp } from 'ionicons/icons';
import {
	IonContent,
	IonGrid,
	IonRow,
	IonCol,
	IonButton,
	IonItem,
	IonList,
	IonInput,
	IonIcon,
	IonLabel,
} from '@ionic/angular/standalone';

import { ContactFieldsComponent } from '../../../shared/contact-fields.component';
import { CredentialFieldsComponent } from '../../../shared/credential-fields.component';
import { PasswordToggleDirective } from '../../../shared/password-toggle.directive';

@Component({
	selector: 'app-profile',
	templateUrl: './profile.page.html',
	styleUrls: ['./profile.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ContactFieldsComponent, CredentialFieldsComponent, PasswordToggleDirective,
		RouterLink,
		ReactiveFormsModule,
		NiceFormErrorPipe,
		TranslateModule,
		IonContent,
		IonGrid,
		IonRow,
		IonCol,
		IonButton,
		IonIcon,
		IonLabel,
		IonItem,
		IonList,
		IonInput,
	],
})
export class ProfilePage {
	protected readonly passwordFields = [
		{ key: 'oldPassword', label: 'PROFILE.CURRENT_PASSWORD', autocomplete: 'current-password' },
		{ key: 'newPassword', label: 'PROFILE.NEW_PASSWORD', autocomplete: 'new-password' },
	] as const;
	private readonly viewService = inject(ProfilePageService);

	public readonly profileForm = this.viewService.profileForm;

	public readonly changeEmailForm = this.viewService.changeEmailForm;
	public readonly recoveringEmail = this.viewService.recoveringEmail;

	public readonly changePasswordForm = this.viewService.changePasswordForm;

	public readonly userProfile = toSignal(this.viewService.userProfile$, {
		initialValue: undefined,
	});
	public readonly updateProfile = (): Promise<void> =>
		this.viewService.updatePublicProfile();

	public readonly changeEmailAddress = (): Promise<void> =>
		this.viewService.changeEmailAddress();

	public readonly changePassword = (): Promise<void> =>
		this.viewService.changePassword();

	constructor() {
		addIcons({ arrowBackSharp });
	}
}
