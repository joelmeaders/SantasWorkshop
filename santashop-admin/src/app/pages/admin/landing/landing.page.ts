import { inject, ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { StaffNavigation } from '../../../shared/components/navigation/staff-navigation';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-landing',
	templateUrl: './landing.page.html',
	styleUrls: ['./landing.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, RouterLink,
	],
})
export class LandingPage {
	protected readonly navigation = inject(StaffNavigation);
}
