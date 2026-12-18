import { RegistrationEmail } from './registration-email';
import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

@Component({
	providers: [RegistrationEmail],
	selector: 'admin-resend-email',
	templateUrl: './resend-email.page.html',
	styleUrls: ['./resend-email.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, ReactiveFormsModule,
		FieldDirective,
	],
})
export class ResendEmailPage {
	public readonly delivery = inject(RegistrationEmail);
}
