import { FormGroup } from '@angular/forms';
import { emailControl, passwordControl, type TextControl } from '@santashop/core/customer';

export interface ChangeEmailForm {
	password: TextControl;
	emailAddress: TextControl;
}

export interface ChangePasswordForm {
	oldPassword: TextControl;
	newPassword: TextControl;
}

export const changeEmailForm = (): FormGroup<ChangeEmailForm> =>
	new FormGroup({ password: passwordControl(), emailAddress: emailControl() });

export const changePasswordForm = (): FormGroup<ChangePasswordForm> =>
	new FormGroup({ oldPassword: passwordControl(), newPassword: passwordControl() });
