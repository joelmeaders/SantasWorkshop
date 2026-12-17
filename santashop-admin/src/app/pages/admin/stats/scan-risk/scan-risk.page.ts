import { ScanRiskReport } from './scan-risk-report';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

@Component({
	providers: [ScanRiskReport],
	selector: 'admin-scan-risk',
	templateUrl: './scan-risk.page.html',
	styleUrls: ['./scan-risk.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminDatePipe, HeaderComponent,
		RouterLink,
	],
})
export class ScanRiskPage {
	protected readonly report = inject(ScanRiskReport);
}
