import { signal, type Signal } from '@angular/core';
import { newAuthForm } from '@santashop/core/customer';
import type { Auth } from '@santashop/models';

export class ReviewEmail {
	public readonly form = newAuthForm();
	public readonly editing = signal(false);

	constructor(private readonly busy: Signal<boolean>) {}

	public open(): void {
		if (!this.busy()) this.editing.set(true);
	}

	public close(): void {
		this.form.reset();
		this.editing.set(false);
	}

	public request(): Auth | undefined {
		if (this.busy()) return;
		if (this.form.invalid) {
			this.form.markAllAsTouched();
			return;
		}
		const { emailAddress, password } = this.form.getRawValue();
		return emailAddress && password ? { emailAddress, password } : undefined;
	}
}
