import { FormControl, Validators } from '@angular/forms';

export const nameFields = [
	{ key: 'firstName', label: 'First Name', placeholder: 'Parent first name',
		min: 2, max: 20, error: 'Enter between 2-20 characters' },
	{ key: 'lastName', label: 'Last Name', placeholder: 'Parent last name',
		min: 2, max: 25, error: 'Enter between 2-25 characters' },
] as const;

export function nameControls(person?: { firstName?: string; lastName?: string }): Record<string, FormControl<string | null>> {
	return Object.fromEntries(nameFields.map(({ key, min, max }) => [
		key, new FormControl(person?.[key] ?? null, [
			Validators.required, Validators.minLength(min), Validators.maxLength(max),
		]),
	]));
}
