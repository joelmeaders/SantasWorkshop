import { AdminLanguageService } from '../../preferences/admin-language.service';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, computed, input, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { IonButton } from '@ionic/angular/standalone';
import { downloadReportCsv, reportCellValue, ReportCell, ReportLabel } from '../../helpers/report-export';

type ReportRows = readonly (readonly ReportCell[])[];

@Component({
	selector: 'admin-report-table',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AdminTextPipe, IonButton, NgTemplateOutlet],
	template: `
		@let title = caption() | adminText;
		<ion-button fill="outline" (click)="download()" [disabled]="!rows().length">
			{{ 'Download {{v0}} CSV' | adminText: { v0: title } }}
		</ion-button>
		<ng-template #reportRow let-cells>
			<tr>
				@for (cell of cells; track $index) {
					@if ($first) {
						<th scope="row">
							{{ displayCell(cell, $index) }}
							@if (description(cell); as explanation) {
								<small class="label-description">{{ explanation | adminText }}</small>
							}
						</th>
					} @else {
						<td>{{ displayCell(cell, $index) }}</td>
					}
				}
			</tr>
		</ng-template>
		<div class="table-scroll" role="region" [attr.aria-label]="title" tabindex="0">
			<table>
				<caption>{{ title }}</caption>
				<thead>
					<tr>
						@for (column of columns(); track $index) {
							<th scope="col">
								{{ cellValue(column) | adminText }}
								@if (description(column); as explanation) {
									<small class="label-description">{{ explanation | adminText }}</small>
								}
							</th>
						}
					</tr>
				</thead>
				<tbody>
					@for (row of displayRows() ?? rows(); track $index) {
						<ng-container *ngTemplateOutlet="reportRow; context: { $implicit: row }" />
					} @empty {
						<tr><td [attr.colspan]="columns().length">{{ emptyText() | adminText }}</td></tr>
					}
				</tbody>
				@if (totals(); as total) {
					<tfoot>
						<ng-container *ngTemplateOutlet="reportRow; context: { $implicit: total }" />
					</tfoot>
				}
			</table>
		</div>
	`,
	styles: `
		:host {
			display: block;
			margin: 1rem 0;
		}
		.table-scroll {
			overflow-x: auto;
			border: 1px solid var(--admin-border);
			border-radius: 10px;
			background: var(--admin-surface);
		}
		table {
			border-collapse: collapse;
			width: 100%;
		}
		caption {
			font-size: 1rem;
			font-weight: 600;
			text-align: start;
			padding: 0.75rem;
		}
		th,
		td {
			padding: 0.65rem 0.75rem;
			text-align: start;
			border-bottom: 1px solid var(--ion-color-step-200, #ccc);
			vertical-align: top;
		}
		.label-description {
			display: block;
			margin-top: 0.25rem;
			font-size: 0.8125rem;
			font-weight: 400;
			line-height: 1.4;
			color: var(--ion-text-color, #222);
			max-width: 32rem;
		}
		thead,
		tfoot {
			background: var(--ion-color-light, #f4f5f8);
		}
	`,
})
export class ReportTableComponent {
	private readonly language = inject(AdminLanguageService);
	private readonly formats = computed(() => {
		const locale = this.language.locale();
		const utc = { dateStyle: 'medium', timeZone: 'UTC' } as const;
		return {
			date: new Intl.DateTimeFormat(locale, utc),
			timestamp: new Intl.DateTimeFormat(locale, { ...utc, timeStyle: 'short' }),
			percent: new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }),
			number: new Intl.NumberFormat(locale),
		};
	});

	public readonly columnFormats = input<Record<number, 'calendar-date' | 'utc-date-time' | 'percent'>>({});
	public readonly caption = input.required<string>();
	public readonly columns = input.required<readonly (string | ReportLabel)[]>();
	public readonly rows = input.required<ReportRows>();
	public readonly displayRows = input<ReportRows>();
	public readonly totals = input<readonly ReportCell[]>();
	public readonly filename = input.required<string>();
	public readonly emptyText = input('No data in this report.');
	public readonly exportContext = input<ReportRows>([]);
	public readonly cellValue = reportCellValue;

	public displayCell(cell: ReportCell, column: number): string {
		const value = this.cellValue(cell);
		if (value == null) return this.language.text('Unavailable');
		if (typeof value === 'number') return this.formats().number.format(value);
		const format = this.columnFormats()[column];
		if (format === 'percent' && /^\d+(\.\d+)?%$/.test(value)) {
			return this.formats().percent.format(Number.parseFloat(value) / 100);
		}
		if ((format === 'calendar-date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) ||
			(format === 'utc-date-time' && /^\d{4}-.*Z$/.test(value))) {
			const date = new Date(value);
			if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value.slice(0, 10)) {
				return this.language.text('Unavailable');
			}
			return format === 'calendar-date' ? this.formats().date.format(date) : this.formats().timestamp.format(date) + ' UTC';
		}
		return this.language.text(value);
	}

	public description(cell: ReportCell): string | undefined {
		return cell && typeof cell === 'object' ? cell.description : undefined;
	}

	public download(): void {
		if (!this.rows().length) return;
		const total = this.totals();
		downloadReportCsv(this.filename(), [
			...this.exportContext(),
			this.columns(),
			...this.rows(),
			...(total ? [total] : []),
		]);
	}
}
