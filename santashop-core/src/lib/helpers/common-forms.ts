import { FormBuilder } from '@angular/forms';

export abstract class CommonForms {
	public static readonly formBuilder = (): FormBuilder => new FormBuilder();

	public static messages(
		minLength?: string | number, maxLength?: string | number,
	): Record<'required' | 'minLength' | 'maxLength', { type: string; message: string }> {
		const message = `Must be between ${minLength}-${maxLength} characters`;
		return {
			required: { type: 'required', message: 'This field is required' },
			minLength: { type: 'minlength', message },
			maxLength: { type: 'maxlength', message },
		};
	}
}
