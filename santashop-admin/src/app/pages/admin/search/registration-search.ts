import { type Signal, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, Validators, type ValidatorFn } from '@angular/forms';
import { Router } from '@angular/router';
import { LookupService } from '../../../shared/services/lookup.service';

const methods = {
	name: { label: 'Name & Zip Code', title: 'Search: Last Name & Zip' },
	email: { label: 'Email Address', title: 'Search: Email' },
	code: { label: 'Registration Code', title: 'Search: Registration Code' },
};
export type Method = keyof typeof methods;

function field(...validators: ValidatorFn[]): FormControl<string> {
	return new FormControl('', { nonNullable: true, validators: [Validators.required, ...validators] });
}

export class RegistrationSearch {
	constructor(private readonly directMethod: Signal<Method | undefined>) {}

	private readonly service = inject(LookupService);
	private readonly router = inject(Router);
	public readonly choice = signal<Method>('name');
	public readonly methods = methods;
	public readonly choices = Object.keys(methods) as Method[];
	public readonly method = computed(() => this.directMethod() ?? this.choice());

	// Each method retains its own draft while staff switch between them.
	public readonly forms = {
		name: new FormGroup({
			lastName: field(Validators.minLength(2), Validators.maxLength(20)),
			zipCode: field(Validators.pattern(/^\d{5}$/)),
		}),
		email: new FormGroup({ emailAddress: field(Validators.email) }),
		code: new FormGroup({ code: field(Validators.minLength(7), Validators.maxLength(8)) }),
	};
	public readonly form = computed(() => this.forms[this.method()]);

	public submit(): boolean {
		const form = this.form();
		if (!form.valid) {
			form.markAllAsTouched();
			return false;
		}
		const value = form.getRawValue();
		if ('code' in value) this.service.searchByCode(value.code);
		else if ('emailAddress' in value) this.service.searchByEmail(value.emailAddress);
		else this.service.searchByLastNameZip(value.lastName, value.zipCode);
		void this.router.navigateByUrl('/admin/search/results');
		return true;
	}
}
