import { CheckInReport } from './check-in-report';
import { inject, ChangeDetectionStrategy, Component } from '@angular/core';
import { reportImports } from '../report-actions.component';
import { CheckInTimingComponent } from './check-in-timing.component';

@Component({
	providers: [CheckInReport],
	selector: 'admin-check-in',
	templateUrl: './check-in.page.html',
	styleUrls: ['./check-in.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [...reportImports, CheckInTimingComponent],
})
export class CheckInPage {
	protected readonly report = inject(CheckInReport);
}
