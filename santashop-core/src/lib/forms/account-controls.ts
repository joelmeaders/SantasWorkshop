import { FormControl, Validators, type ValidatorFn } from '@angular/forms';
import { SIGNUP_PASSWORD_MAX_LENGTH, SIGNUP_PASSWORD_MIN_LENGTH } from '@santashop/models';

export type TextControl = FormControl<string | undefined>;

export interface ContactControls {
	firstName: TextControl;
	lastName: TextControl;
	zipCode: TextControl;
}

export function requiredText(...checks: ValidatorFn[]): TextControl {
	return new FormControl<string | undefined>(undefined, {
		nonNullable: true, validators: [Validators.required, ...checks],
	});
}

export function contactControls(): ContactControls {
	const name = (): TextControl => requiredText(Validators.minLength(2), Validators.maxLength(25));
	return {
		firstName: name(),
		lastName: name(),
		zipCode: requiredText(Validators.maxLength(5), Validators.pattern(/^\d{5}/)),
	};
}

export function emailControl(): TextControl {
	return requiredText(Validators.minLength(5), Validators.maxLength(254), Validators.email);
}

export function passwordControl(): TextControl {
	return requiredText(Validators.minLength(SIGNUP_PASSWORD_MIN_LENGTH), Validators.maxLength(SIGNUP_PASSWORD_MAX_LENGTH));
}
