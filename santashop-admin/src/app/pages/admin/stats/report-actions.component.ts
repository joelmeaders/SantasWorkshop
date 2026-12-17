import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ReportChartComponent } from './report-chart.component';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { ReportFreshnessComponent } from '../../../shared/components/report-freshness/report-freshness.component';
import { ReportTableComponent } from '../../../shared/components/report-table/report-table.component';
import { getShopSchedule } from '../../../shared/helpers';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';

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
