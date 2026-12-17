import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '@santashop/core/admin';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { RegistrationReviewPageComponent } from './registration-review-page.component';

@Component({
	selector: 'admin-registration-review-route',
	imports: [
		AdminTextPipe,
		HeaderComponent,
		RegistrationReviewPageComponent,
	],
	template: `
		<admin-header
			[title]="'Registration review' | adminText"
			backRoute="/admin/landing"
		/>
		<div class="shop-content shop-padding">
			<admin-registration-review-page
				[enabled]="true"
				[claims]="claims() ?? undefined"
			/>
		</div>
	`,
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegistrationReviewRoutePage {
	public readonly claims = toSignal(inject(AuthService).claimsResolved$, {
		initialValue: undefined,
	});
}
