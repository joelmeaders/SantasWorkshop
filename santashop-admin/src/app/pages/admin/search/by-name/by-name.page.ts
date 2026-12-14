import { ChangeDetectionStrategy, Component } from '@angular/core';
import { UntypedFormGroup, Validators } from '@angular/forms';
import { SearchForm, searchField, searchImports } from '../search-form';

@Component({
	selector: 'admin-by-name',
	templateUrl: '../search-form.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: searchImports,
})
export class ByNamePage extends SearchForm {
	public readonly title = 'Search: Last Name & Zip';
	public readonly form = new UntypedFormGroup({
		lastName: searchField(),
		zipCode: searchField(Validators.maxLength(5), Validators.pattern(/^\d{5}$/), Validators.minLength(5)),
	});

	public search(): void {
		this.searchService.searchByLastNameZip(this.form.value.lastName, this.form.value.zipCode);
	}
}
