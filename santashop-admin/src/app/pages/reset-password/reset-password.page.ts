import { FieldDirective } from '@santashop/core/ui';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	ElementRef,
	inject,
	Injector,
	viewChild,
} from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService, PasswordResetForm, SubmitOnEnterDirective } from '@santashop/core/admin';
import { HeaderComponent } from '../../shared/components/header/header.component';
import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-reset-password',
	templateUrl: './reset-password.page.html',
	styleUrl: './reset-password.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, RouterLink, AdminTextPipe, HeaderComponent, SubmitOnEnterDirective,
		FieldDirective,
	],
})
export class ResetPasswordPage {
	private readonly auth = inject(AuthService);
	private readonly injector = inject(Injector);
	private readonly emailInput = viewChild<ElementRef<HTMLInputElement>>('emailInput');
	public readonly reset = new PasswordResetForm((address) => this.auth.resetPassword(address));

	public changeEmail(): void {
		this.reset.clear();
		afterNextRender(() => { this.emailInput()?.nativeElement.focus(); }, { injector: this.injector });
	}

	public requestReset(): void {
		void this.reset.submit();
		if (this.reset.email.invalid) this.emailInput()?.nativeElement.focus();
	}
}
