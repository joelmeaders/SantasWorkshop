import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators, type ValidatorFn } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon, IonInput, IonItem, IonLabel, IonList, IonRouterLink } from '@ionic/angular/standalone';
import { SubmitOnEnterDirective } from '@santashop/core/admin';
import { addIcons } from 'ionicons';
import { backspaceOutline, searchOutline } from 'ionicons/icons';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';
import { LookupService } from '../../../shared/services/lookup.service';

const methods = {
	name: { label: 'Name & Zip Code', title: 'Search: Last Name & Zip' },
	email: { label: 'Email Address', title: 'Search: Email' },
	code: { label: 'Registration Code', title: 'Search: Registration Code' },
};
type Method = keyof typeof methods;

function field(...validators: ValidatorFn[]): FormControl<string> {
	return new FormControl('', { nonNullable: true, validators: [Validators.required, ...validators] });
}

@Component({
	selector: 'admin-search',
	templateUrl: './search.page.html',
	styleUrl: './search.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, RouterLink, IonRouterLink, HeaderComponent, AdminTextPipe, SubmitOnEnterDirective,
		IonContent, IonList, IonItem, IonInput, IonLabel, IonButton, IonIcon,
	],
})
export class SearchPage {
	private readonly service = inject(LookupService);
	private readonly router = inject(Router);
	public readonly directMethod = input<Method | undefined>(inject(ActivatedRoute).snapshot.data?.['method']);
	public readonly choice = signal<Method>('name');
	protected readonly methods = methods;
	protected readonly choices = Object.keys(methods) as Method[];
	protected readonly method = computed(() => this.directMethod() ?? this.choice());
	protected readonly results = '/admin/search/results';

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

	constructor() {
		addIcons({ backspaceOutline, searchOutline });
	}

	public search(): boolean {
		const form = this.form();
		if (!form.valid) {
			form.markAllAsTouched();
			return false;
		}
		const value = form.getRawValue();
		if ('code' in value) this.service.searchByCode(value.code);
		else if ('emailAddress' in value) this.service.searchByEmail(value.emailAddress);
		else this.service.searchByLastNameZip(value.lastName, value.zipCode);
		return true;
	}

	protected submit(): void {
		if (this.search()) void this.router.navigateByUrl(this.results);
	}
}
