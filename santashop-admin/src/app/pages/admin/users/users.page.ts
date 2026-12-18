import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';
import { StaffService } from './staff.service';

@Component({
	providers: [StaffService],
	selector: 'admin-users',
	templateUrl: './users.page.html',
	styleUrls: ['./users.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent,
	],
})
export class UsersPage {
	protected readonly staff = inject(StaffService);
}
