import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ReportTableComponent } from '../../../../shared/components/report-table/report-table.component';
import { CheckInReport } from './check-in-report';

@Component({
	selector: 'admin-check-in-timing',
	templateUrl: './check-in-timing.component.html',
	styleUrl: './check-in-timing.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AdminDatePipe, AdminTextPipe, ReportTableComponent],
})
export class CheckInTimingComponent {
	protected readonly report = inject(CheckInReport);
	protected readonly ranges = [
		'More than 30 minutes early',
		'Over 5, up to 30 minutes early',
		'Within 5 minutes',
		'Over 5, up to 30 minutes late',
		'More than 30 minutes late',
	];
	protected readonly dayColumns = [
		{ label: 'Scheduled day', format: 'calendar-date' as const },
		'Matched check-ins',
		'Early',
		'Within 5 minutes',
		'Late',
		'Average minutes from appointment',
	];
}
