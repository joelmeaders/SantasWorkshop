import { FormControl, FormGroup, Validators } from '@angular/forms';
import {
	type ContactControls, type TextControl, contactControls, emailControl, passwordControl, requiredText,
} from '@santashop/core/customer';

export interface OnboardUserForm extends ContactControls {
	emailAddress: TextControl;
	password: TextControl;
	referredBy: TextControl;
	legal: FormControl<boolean | Date | undefined>;
	newsletter: FormControl<boolean | undefined>;
}

export const newOnboardUserForm = (): FormGroup<OnboardUserForm> =>
	new FormGroup<OnboardUserForm>({
		...contactControls(),
		emailAddress: emailControl(),
		password: passwordControl(),
		referredBy: requiredText(),
		legal: new FormControl(false, { nonNullable: true, validators: Validators.requiredTrue }),
		newsletter: new FormControl(false, { nonNullable: true }),
	});
