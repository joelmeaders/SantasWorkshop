import { StaffNavigation } from './shared/components/navigation/staff-navigation';
import { RouterOutlet } from '@angular/router';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { StaffSession } from './shared/services/staff-session';
import { AdminNavigationComponent } from './shared/components/navigation/admin-navigation.component';

@Component({
	selector: 'admin-session',
	imports: [RouterOutlet, AdminNavigationComponent],
	providers: [StaffSession, StaffNavigation],
	template:
		'@if (session.active()) { <aside><admin-navigation /></aside><div class="workspace"><router-outlet /></div> }',
	styles: `
		:host {
			display: flex;
			flex-direction: row;
			height: 100%;
		}
		aside {
			display: none;
		}
		.workspace {
			position: relative;
			flex: 1;
			min-width: 0;
		}
		@media (min-width: 1024px) {
			aside {
				display: block;
				width: 248px;
				flex: 0 0 248px;
			}
		}
	`,
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminSessionComponent {
	protected readonly session = inject(StaffSession);
}
