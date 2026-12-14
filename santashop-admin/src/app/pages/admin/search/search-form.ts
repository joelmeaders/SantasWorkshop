import { NgTemplateOutlet } from '@angular/common';
import { Directive, inject, input } from '@angular/core';
import { ReactiveFormsModule, UntypedFormGroup, UntypedFormControl, Validators, type ValidatorFn } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
	IonButton, IonContent, IonIcon, IonInput, IonItem, IonLabel, IonList, IonNote, IonRouterLink,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { backspaceOutline, searchOutline } from 'ionicons/icons';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';
import { SearchService } from './search.service';

export const searchImports = [
	NgTemplateOutlet, ReactiveFormsModule, RouterLink, IonRouterLink, HeaderComponent, AdminTextPipe,
	IonContent, IonList, IonItem, IonInput, IonLabel, IonButton, IonIcon, IonNote,
];

export function searchField(...validators: ValidatorFn[]): UntypedFormControl {
	return new UntypedFormControl(undefined, {
		nonNullable: true,
		validators: [Validators.required, ...validators],
	});
}

@Directive()
export abstract class SearchForm {
	public readonly embedded = input(false);
	protected readonly searchService = inject(SearchService);
	public abstract readonly title: string;
	public abstract readonly form: UntypedFormGroup;
	public abstract search(): void;

	constructor() {
		addIcons({ backspaceOutline, searchOutline });
	}

	public reset(): void {
		this.form.reset();
	}

	protected showError(name: string): boolean {
		const control = this.form.controls[name];
		return control.touched && control.invalid;
	}
}
