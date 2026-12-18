import { computed, signal } from '@angular/core';
import { FormControl, Validators } from '@angular/forms';

// An existing account need not meet today's new-account length limits.
export function existingEmailControl(): FormControl<string> {
	return new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] });
}

export class PasswordResetForm {
	private readonly status = signal<'ready' | 'sending' | 'accepted' | 'failed'>('ready');
	public readonly email = existingEmailControl();
	public readonly pending = computed(() => this.status() === 'sending');
	public readonly accepted = computed(() => this.status() === 'accepted');
	public readonly failed = computed(() => this.status() === 'failed');

	constructor(
		private readonly send: (address: string) => Promise<void>,
		private readonly onFailure?: () => Promise<void>,
	) {}

	public clear(): void {
		if (this.pending()) return;
		this.email.reset();
		this.status.set('ready');
	}

	public async submit(): Promise<void> {
		if (this.pending() || this.accepted()) return;
		const address = this.email.value.trim();
		this.email.setValue(address);
		this.email.markAsTouched();
		if (this.email.invalid) return;
		this.status.set('sending');
		let result: 'accepted' | 'failed' = 'accepted';
		try {
			await this.send(address);
		} catch {
			// Never expose provider details or whether the address has an account.
			result = 'failed';
			if (this.email.value === address) await this.onFailure?.();
		} finally {
			this.status.set(this.email.value === address ? result : 'ready');
		}
	}
}
