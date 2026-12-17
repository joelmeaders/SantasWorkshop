import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, inject, OnDestroy } from '@angular/core';
import { StaffSession } from '../../../../shared/services/staff-session';
import { HeaderComponent } from '../../../../shared/components/header/header.component';

import { RouterLink } from '@angular/router';

@Component({
	selector: 'admin-confirmation',
	templateUrl: './confirmation.page.html',
	styleUrls: ['./confirmation.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		HeaderComponent,
		RouterLink,
	],
})
export class ConfirmationPage implements OnDestroy {
	private readonly checkinContext = inject(StaffSession);

	public readonly checkin = this.checkinContext.checkin;

	public ngOnDestroy(): void {
		this.checkinContext.reset();
	}
}
