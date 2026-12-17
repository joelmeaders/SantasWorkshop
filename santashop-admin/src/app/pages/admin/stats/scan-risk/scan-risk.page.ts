import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { map } from 'rxjs';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { RefreshableReport } from '../../../../shared/helpers/refreshable-read';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';

@Component({
	selector: 'admin-scan-risk',
	templateUrl: './scan-risk.page.html',
	styleUrls: ['./scan-risk.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminDatePipe, HeaderComponent,
		RouterLink,
	],
})
export class ScanRiskPage extends RefreshableReport {
	private readonly service = inject(ScanRiskService);
	private readonly programYear = inject(PROGRAM_YEAR);
	// A timeline visit carries only the list size. Always read fresh summaries on return.
	protected pageSize: number = inject(Router).currentNavigation()?.previousNavigation?.extras.state?.['scanRiskLimit'] ?? 20;

	public readonly state = this.load(() => {
		const limit = this.pageSize;
		return this.service.summaries(this.programYear, limit + 1).pipe(
			map((rows) => ({ summaries: rows.slice(0, limit), hasMore: rows.length > limit })),
		);
	});

	public loadMore(): void {
		this.pageSize += 20;
		this.refresh();
	}
}
