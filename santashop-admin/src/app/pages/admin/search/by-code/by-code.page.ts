import { ChangeDetectionStrategy, Component } from '@angular/core';
import { UntypedFormGroup, Validators } from '@angular/forms';
import { SearchForm, searchField, searchImports } from '../search-form';

@Component({
	selector: 'admin-by-code',
	templateUrl: '../search-form.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: searchImports,
})
export class ByCodePage extends SearchForm {
	public readonly title = 'Search: Registration Code';
	public readonly form = new UntypedFormGroup({
		code: searchField(Validators.maxLength(8), Validators.minLength(7)),
	});

	public search(): void {
		this.searchService.searchByCode(this.form.value.code);
	}
}
