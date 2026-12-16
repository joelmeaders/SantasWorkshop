import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AppStateService } from '@santashop/core/admin/firestore';

@Component({
	selector: 'admin-admin',
	templateUrl: './admin.page.html',
	styleUrls: ['./admin.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		RouterLinkActive,
		RouterLink,
		RouterOutlet,
	],
})
export class AdminPage {
	public readonly checkinEnabled = toSignal(inject(AppStateService).checkinEnabled$, { initialValue: false });
}
