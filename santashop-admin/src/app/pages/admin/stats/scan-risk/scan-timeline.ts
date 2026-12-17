import { toSignal } from '@angular/core/rxjs-interop';
import { Injectable, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { combineLatest } from 'rxjs';
import { RefreshableReport } from '../../../../shared/helpers/refreshable-read';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';

@Injectable()
export class ScanTimeline extends RefreshableReport {
	private readonly service = inject(ScanRiskService);
	private readonly programYear = inject(PROGRAM_YEAR);

	private readonly route = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
	public readonly state = this.load(this.route, (params) => {
		const uid = params.get('uid') ?? '';
		return combineLatest({
			checkIn: this.service.checkIn(uid),
			attempts: this.service.attempts(this.programYear, uid),
		});
	});
}
