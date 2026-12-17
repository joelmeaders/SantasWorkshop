import { type Method, RegistrationSearch } from './registration-search';
import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SubmitOnEnterDirective } from '@santashop/core/admin';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-search',
	templateUrl: './search.page.html',
	styleUrl: './search.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, RouterLink, HeaderComponent, AdminTextPipe, SubmitOnEnterDirective,
		FieldDirective,
	],
})
export class SearchPage {
	public readonly directMethod = input<Method | undefined>(inject(ActivatedRoute).snapshot.data?.['method']);
	protected readonly lookup = new RegistrationSearch(this.directMethod);
}
