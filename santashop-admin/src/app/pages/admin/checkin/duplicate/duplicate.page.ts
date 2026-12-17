import { BlockedScan } from './blocked-scan';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HeaderComponent } from '../../../../shared/components/header/header.component';


@Component({
	providers: [BlockedScan],
	selector: 'admin-duplicate',
	templateUrl: './duplicate.page.html',
	styleUrls: ['./duplicate.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		HeaderComponent,
		AdminDatePipe,
	],
})
export class DuplicatePage {
	protected readonly scan = inject(BlockedScan);
}
