import { signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, it, expect } from 'vitest';
import { type ReportColumns, ReportTable } from './report-table';

describe('ReportTable', () => {
	const columns = signal<ReportColumns>([]);
	let table: ReportTable;
	beforeEach(() => {
		columns.set([]);
		table = TestBed.runInInjectionContext(() => new ReportTable({
			columns, rows: signal([]), filename: signal('report'), totals: signal(undefined), exportContext: signal([]),
		}));
	});

	it('keeps zero distinct from missing report values in either language', async () => {
		expect(table.displayCell(0, 0)).toBe('0');
		expect(table.displayCell(undefined, 0)).toBe('Unavailable');
		await firstValueFrom(TestBed.inject(TranslateService).use('es'));
		expect(table.displayCell(0, 0)).toBe('0');
		expect(table.displayCell(null, 0)).toBe('No disponible');
	});
	it('applies calendar, UTC and percentage formats only to matching values', () => {
		columns.set([
			'Reference',
			{ label: 'Day', format: 'calendar-date' },
			{ label: 'Updated', format: 'utc-date-time' },
			{ label: 'Rate', format: 'percent' },
		]);
		expect(table.displayCell('2026-12-08', 1)).toBe('Dec 8, 2026');
		expect(table.displayCell('2026-12-08T00:15:00Z', 2)).toBe(
			'Dec 8, 2026, 12:15 AM UTC',
		);
		expect(table.displayCell('12%', 3)).toBe('12.0%');
		expect(table.displayCell('2026-02-30', 1)).toBe('Unavailable');
		expect(table.displayCell('2026-13-01T19:00:00Z', 2)).toBe('Unavailable');
		expect(table.displayCell('2026-02-30', 0)).toBe('2026-02-30');
		const label = {
			label: 'Canceled',
			description: 'Registrations currently marked as canceled.',
		};
		expect(table.displayCell(label, 1)).toBe(label.label);
		expect(table.description(label)).toBe(label.description);
		expect(table.description(0)).toBeUndefined();

		columns.set([{ label: 'Rate', format: 'percent' }, 'Reference']);
		expect(table.displayCell('12%', 0)).toBe('12.0%');
		expect(table.displayCell('2026-12-08', 1)).toBe('2026-12-08');
	});
});
