import { ChangeDetectionStrategy, Component } from '@angular/core';
import { UntypedFormGroup, Validators } from '@angular/forms';
import { SearchForm, searchField, searchImports } from '../search-form';

@Component({
	selector: 'admin-by-email',
	templateUrl: '../search-form.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: searchImports,
})
export class ByEmailPage extends SearchForm {
	public readonly title = 'Search: Email';
	public readonly form = new UntypedFormGroup({
		emailAddress: searchField(Validators.email),
	});

	public search(): void {
		this.searchService.searchByEmail(this.form.value.emailAddress);
	}
}
