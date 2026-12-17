import { ScanTimeline } from './scan-timeline';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

@Component({
	providers: [ScanTimeline],
	selector: 'admin-scan-risk-detail',
	templateUrl: './scan-risk-detail.page.html',
	styleUrls: ['./scan-risk.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminDatePipe, HeaderComponent,
	],
})
export class ScanRiskDetailPage {
	protected readonly report = inject(ScanTimeline);
}
