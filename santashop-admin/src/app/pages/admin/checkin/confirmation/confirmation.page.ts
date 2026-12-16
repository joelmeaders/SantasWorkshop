import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, inject, OnDestroy } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CheckInContextService } from '../../../../shared/services/check-in-context.service';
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
	private readonly checkinContext = inject(CheckInContextService);

	public readonly checkin = toSignal(this.checkinContext.checkin$, {
		initialValue: undefined,
	});

	public ngOnDestroy(): void {
		this.checkinContext.reset();
	}
}
