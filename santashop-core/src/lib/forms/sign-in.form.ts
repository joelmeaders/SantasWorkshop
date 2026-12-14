import { FormGroup } from '@angular/forms';
import { emailControl, passwordControl, type TextControl } from './account-controls';

export interface SignInForm {
	emailAddress: TextControl;
	password: TextControl;
}

export const newAuthForm = (): FormGroup<SignInForm> =>
	new FormGroup({ emailAddress: emailControl(), password: passwordControl() });
