import { StaffSignIn } from './staff-sign-in';
import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SubmitOnEnterDirective } from '@santashop/core/admin';
import { config } from '../../../config';
import { HeaderComponent } from '../../shared/components/header/header.component';
import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';

@Component({
	providers: [StaffSignIn],
	selector: 'admin-sign-in',
	templateUrl: './sign-in.page.html',
	styleUrl: './sign-in.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		RouterLink, AdminTextPipe, HeaderComponent, ReactiveFormsModule, SubmitOnEnterDirective,
		FieldDirective,
	],
})
export class SignInPage {
	protected readonly account = inject(StaffSignIn);
	public readonly environmentName = `${config.name}_${config.label}`;
	public readonly environmentVersion = config.version;
}
