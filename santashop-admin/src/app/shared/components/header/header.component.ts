import { DialogDirective } from '@santashop/core/ui';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import {
	ChangeDetectionStrategy,
	Component,
	input,
	signal,
} from '@angular/core';
import { AdminPreferencesComponent } from '../../preferences/admin-preferences.component';

import { RouterLink } from '@angular/router';

@Component({
	selector: 'admin-header',
	templateUrl: './header.component.html',
	styleUrls: ['./header.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		AdminPreferencesComponent,
		RouterLink,
		DialogDirective,
	],
})
export class HeaderComponent {
	public readonly preferencesOpen = signal(false);
	public readonly showBack = input(true);
	public readonly title = input<string>();

	public readonly backRoute = input('/admin');
}
