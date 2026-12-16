import { SelectDirective, OptionDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { PROGRAM_YEAR, SHOP_DAYS } from '@santashop/core/admin/firestore';
import { ReportChartComponent } from './report-chart.component';
import type { Observable } from 'rxjs';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { ReportFreshnessComponent } from '../../../shared/components/report-freshness/report-freshness.component';
import { ReportTableComponent } from '../../../shared/components/report-table/report-table.component';
import { getShopSchedule, getStatsCollection } from '../../../shared/helpers';
import { reportDate, type ReportCell } from '../../../shared/helpers/report-export';
import { RefreshableReport } from '../../../shared/helpers/refreshable-read';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';
import { AdminReadRepository } from '../../../shared/services/admin-read-repository.service';

@Component({
	selector: 'admin-report-actions',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AdminTextPipe, SelectDirective, OptionDirective],
	template: `
		<div class="shop-item">
			<shop-select [coreLabel]="'Program year' | adminText"
				[okText]="'OK' | adminText" [cancelText]="'Cancel' | adminText"
				[value]="year()" (choice)="selected.emit($event)">
				@for (entry of schedule(); track entry.year) {
					<shop-option [coreValue]="entry.year">{{ entry.year }}</shop-option>
				}
			</shop-select>
		</div>
		<button class="shop-button" type="button" [class.shop-margin]="margin()" data-fill="outline" (click)="refresh.emit()">
			{{ 'Refresh report' | adminText }}
		</button>
	`,
})
export class ReportActionsComponent {
	public readonly year = input.required<number>();
	public readonly schedule = input.required<ReturnType<typeof getShopSchedule>>();
	public readonly margin = input(false);
	public readonly selected = output<number>();
	public readonly refresh = output<void>();
}

export const reportImports = [
	ReportChartComponent, AdminTextPipe, HeaderComponent,
	ReportActionsComponent, ReportTableComponent, ReportFreshnessComponent,
];

export abstract class AnnualReport extends RefreshableReport {
	protected readonly language = inject(AdminLanguageService);
	protected readonly httpService = inject(AdminReadRepository);
	public readonly programYear = inject(PROGRAM_YEAR);
	public readonly schedule = getShopSchedule(this.programYear, inject(SHOP_DAYS, { optional: true }) ?? []);
	public year = this.programYear;

	protected statsForYear<T>(name: string): Observable<T | undefined> {
		return getStatsCollection<T>(this.httpService).read(name + '-' + this.year);
	}

	protected reportContext(updatedAt: unknown, source?: string): ReportCell[][] {
		return [
			['Year', this.year],
			...(source ? [['Source', source]] : []),
			['Updated at (UTC)', reportDate(updatedAt)?.toISOString()],
		];
	}

	public selectYear(year: number): void {
		this.year = year;
		this.refresh();
	}
}
