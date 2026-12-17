import { signal, inject } from '@angular/core';
import { PROGRAM_YEAR, SHOP_DAYS } from '@santashop/core/admin/firestore';
import type { Observable } from 'rxjs';
import { getShopSchedule, getStatsCollection } from '../../../shared/helpers';
import { reportDate, type ReportCell } from '../../../shared/helpers/report-export';
import { RefreshableReport } from '../../../shared/helpers/refreshable-read';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { AdminReadRepository } from '../../../shared/services/admin-read-repository.service';

export abstract class AnnualReport extends RefreshableReport {
	protected readonly language = inject(AdminLanguageService);
	protected readonly httpService = inject(AdminReadRepository);
	public readonly programYear = inject(PROGRAM_YEAR);
	public readonly schedule = getShopSchedule(this.programYear, inject(SHOP_DAYS, { optional: true }) ?? []);
	public readonly year = signal(this.programYear);

	protected statsForYear<T>(name: string, year: number): Observable<T | undefined> {
		return getStatsCollection<T>(this.httpService).read(name + '-' + year);
	}

	protected reportContext(updatedAt: unknown, source?: string): ReportCell[][] {
		return [
			['Year', this.year()],
			...(source ? [['Source', source]] : []),
			['Updated at (UTC)', reportDate(updatedAt)?.toISOString()],
		];
	}
}
