import { FormGroup } from '@angular/forms';
import { passwordControl, type TextControl } from '@santashop/core/customer';

export interface ChangePasswordForm {
	oldPassword: TextControl;
	newPassword: TextControl;
}

export const changePasswordForm = (): FormGroup<ChangePasswordForm> =>
	new FormGroup({ oldPassword: passwordControl(), newPassword: passwordControl() });
