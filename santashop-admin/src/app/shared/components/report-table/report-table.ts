import { AdminLanguageService } from '../../preferences/admin-language.service';
import { type Signal, computed, inject } from '@angular/core';
import { downloadReportCsv, reportCellValue, ReportCell, ReportLabel } from '../../helpers/report-export';

export type ReportRows = readonly (readonly ReportCell[])[];
export type ReportColumns = readonly (string | ReportLabel)[];

interface TableSource {
	readonly columns: Signal<ReportColumns>;
	readonly rows: Signal<ReportRows>;
	readonly totals: Signal<readonly ReportCell[] | undefined>;
	readonly exportContext: Signal<ReportRows>;
	readonly filename: Signal<string>;
}

export class ReportTable {
	constructor(private readonly source: TableSource) {}

	private readonly language = inject(AdminLanguageService);
	private readonly formats = computed(() => {
		const locale = this.language.locale();
		return {
			timestamp: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC', timeStyle: 'short' }),
			percent: new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }),
		};
	});
	public readonly cellValue = reportCellValue;

	public displayCell(cell: ReportCell, column: number): string {
		const value = this.cellValue(cell);
		if (value == null) return this.language.text('Unavailable');
		if (typeof value === 'number') return this.language.numberFormat().format(value);
		const header = this.source.columns()[column];
		const format = typeof header === 'object' ? header.format : undefined;
		if (format === 'percent' && /^\d+(\.\d+)?%$/.test(value)) {
			return this.formats().percent.format(Number.parseFloat(value) / 100);
		}
		if (format === 'calendar-date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
			return this.language.calendarDate(value);
		}
		if (format === 'utc-date-time' && /^\d{4}-.*Z$/.test(value)) {
			const date = new Date(value);
			if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value.slice(0, 10)) {
				return this.language.text('Unavailable');
			}
			return this.formats().timestamp.format(date) + ' UTC';
		}
		return this.language.text(value);
	}

	public description(cell: ReportCell): string | undefined {
		return cell && typeof cell === 'object' ? cell.description : undefined;
	}

	public download(): void {
		const { filename, rows, totals, columns, exportContext } = this.source;
		if (!rows().length) return;
		const total = totals();
		downloadReportCsv(filename(), [...exportContext(), columns(), ...rows(), ...(total ? [total] : [])]);
	}
}
