import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type Chart } from 'chart.js';
import { type Context } from 'chartjs-plugin-datalabels';
import { beforeEach, describe, expect, it } from 'vitest';
import { ReportChart, type ChartKind, type ChartCounts } from './report-chart';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { AdminThemeService } from '../../../shared/preferences/admin-theme.service';

describe('Admin report chart presentation', () => {
	const dark = signal(false);
	const kind = signal<ChartKind>('totals');
	const data = signal<ChartCounts>({ datasets: [] });
	const heading = signal('');
	let chart: ReportChart;
	beforeEach(() => {
		dark.set(false);
		heading.set('');
		data.set({ datasets: [] });
		TestBed.configureTestingModule({ providers: [{ provide: AdminThemeService, useValue: { dark } }] });
		chart = TestBed.runInInjectionContext(() => new ReportChart(heading, kind, data));
	});

	function formatter(chartKind: 'referrals' | 'top-zips' | 'totals' | 'zip-totals'): (value: unknown, ctx: Context) => string | string[] {
		kind.set(chartKind);
		const format = chart.options().plugins.datalabels.formatter;
		if (!format) throw new Error('Missing report formatter');
		return format;
	}

	it('keeps the usual appointment scale and shows overbooked counts without clipping', () => {
		kind.set('appointments');
		heading.set('Appointments by Day');
		for (const count of [0, 405, 450, 601, 1600]) {
			data.set({ labels: ['9am'], datasets: [{ data: [count] }] });
			const max = chart.options().scales?.y.max;
			expect(max).toBe(Math.max(450, count));
			expect(chart.description()).toContain('9am ' + count.toLocaleString('en-US'));
		}
	});

	const context = (labels?: unknown[]): Context => ({ dataIndex: 0, chart: { data: { labels } } }) as Context;

	it('keeps age labels readable without inventing missing counts', () => {
		const group = formatter('totals');
		expect(group(0, context(['Infants']))).toBe('0 Infants');
		expect(group(1200, context([['Age', '3–5']]))).toBe('1,200 Age 3–5');
		expect(String(group(undefined, context())).trim()).toBe('');
	});

	it('preserves the ZIP label and handles missing labels', () => {
		const zip = formatter('zip-totals');
		expect(zip(4, context(['80219']))).toBe('80219');
		for (const labels of [undefined, []]) expect(zip(0, context(labels))).toBe('');
	});

	it.each(['referrals', 'top-zips'] as const)('formats %s labels', (kind) => {
		const format = formatter(kind);
		const suffix = kind === 'referrals' ? '' : ' Shoppers';
		for (const value of [0, 4, undefined]) {
			const series = { dataset: { data: [value], label: 'Friend' } } as Context;
			expect(format(value, series)).toBe((value ?? '') + suffix + ' - Friend');
		}
	});

	it('applies the report palette to ZIP and capacity totals on the first render', () => {
		kind.set('zip-totals');
		data.set({ datasets: [{ data: [1] }] });
		const colors = chart.data().datasets[0].backgroundColor;
		expect(colors).toEqual(expect.arrayContaining(['#a52336', '#326969']));
		kind.set('totals');
		data.set({ datasets: [{ data: [5, 15] }] });
		expect(chart.data().datasets[0]).toMatchObject({
			data: [5, 15], backgroundColor: colors, borderColor: colors,
		});
	});

	it('translates chart labels without changing source data or real zeros', async () => {
		kind.set('totals');
		const source: ChartCounts = { labels: ['Used'], datasets: [{ label: 'Used', data: [0, 1200] }] };
		const original = structuredClone(source);
		data.set(source);
		heading.set('Capacity');
		const english = chart.data();
		expect(chart.description()).toContain('Used 0');
		await TestBed.inject(AdminLanguageService).setLanguage('es');
		const spanish = chart.data();
		expect(chart.description()).toContain('Usados 0');
		expect(spanish.labels).toEqual(['Usados']);
		expect(spanish.datasets[0].label).toBe('Usados');
		expect(spanish.datasets[0].data).toEqual([0, 1200]);
		expect(spanish).not.toBe(english);
		expect(source).toEqual(original);
	});

	it('announces multiline ZIP totals once and names every series in the ranking', async () => {
		kind.set('zip-totals');
		heading.set('Shoppers by ZIP Code');
		data.set({ labels: [['80219', '7 Shoppers']], datasets: [{ data: [7] }] });
		expect(chart.description()).toBe('Shoppers by ZIP Code. 80219 7 Shoppers');
		await TestBed.inject(AdminLanguageService).setLanguage('es');
		kind.set('top-zips');
		heading.set('Shoppers');
		data.set({ labels: [''], datasets: [
			{ label: '80219', data: [7] }, { label: '80222', data: [0] },
		] });
		expect(chart.description()).toBe('Clientes. 80219, 7. 80222, 0');
		const [first, second] = chart.data().datasets;
		expect(first.backgroundColor).not.toBe(second.backgroundColor);
	});

	it('keeps empty chart labels from overlapping and applies theme changes without animation', async () => {
		kind.set('check-ins');
		const light = chart.options();
		const display = light.plugins?.datalabels?.display;
		if (typeof display !== 'function') throw new Error('Expected a chart label visibility function.');
		const labels: Context = { active: false, chart: {} as Chart, dataset: { data: [0, 1200] }, datasetIndex: 0, dataIndex: 0 };
		expect(display(labels)).toBe(false);
		expect(display({ ...labels, dataIndex: 1 })).toBe(true);
		expect(light.animation).toBe(false);
		dark.set(true);
		await TestBed.inject(AdminLanguageService).setLanguage('es');
		const changed = chart.options();
		expect(changed.locale).toBe('es-US');
		expect(changed.color).not.toBe(light.color);
		expect(changed.plugins?.legend?.display).toBe(false);
	});
});
