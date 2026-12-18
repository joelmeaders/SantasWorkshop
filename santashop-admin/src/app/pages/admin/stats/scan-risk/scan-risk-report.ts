import { signal, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { map } from 'rxjs';
import { RefreshableReport } from '../../../../shared/helpers/refreshable-read';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';

@Injectable()
export class ScanRiskReport extends RefreshableReport {
	private readonly service = inject(ScanRiskService);
	private readonly programYear = inject(PROGRAM_YEAR);
	// A timeline visit carries only the list size. Always read fresh summaries on return.
	public readonly pageSize = signal<number>(inject(Router).currentNavigation()?.previousNavigation?.extras.state?.['scanRiskLimit'] ?? 20);

	public readonly state = this.load(this.pageSize, (limit) => {
		return this.service.summaries(this.programYear, limit + 1).pipe(
			map((rows) => ({ summaries: rows.slice(0, limit), hasMore: rows.length > limit })),
		);
	});

	public loadMore(): void {
		this.pageSize.update((limit) => limit + 20);
	}
}
