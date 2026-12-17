import { computed, inject, type Signal } from '@angular/core';
import type { Context } from 'chartjs-plugin-datalabels';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { AdminThemeService } from '../../../shared/preferences/admin-theme.service';

export function chartHour(hour: number, minute = 0): string {
	const minutes = minute ? ':' + String(minute).padStart(2, '0') : '';
	return (hour % 12 || 12) + minutes + (hour < 12 ? 'am' : 'pm');
}

export function chartTotal(values: (number | [number, number] | null)[] = []): number {
	return values.reduce<number>((sum, value) => sum + (Array.isArray(value) ? value[0] : value ?? 0), 0);
}

export function sortByCount<T extends { count: number }>(rows: readonly T[] = []): T[] {
	return [...rows].sort((a, b) => b.count - a.count);
}

export function totalCount(rows: readonly { count: number }[]): number {
	return rows.reduce((sum, row) => sum + row.count, 0);
}

const colors = ['#a52336', '#326969', '#655080', '#876100', '#47619c', '#9e4b23', '#595959'];

export type ChartKind = 'check-ins' | 'appointments' | 'totals' | 'zip-totals' | 'referrals' | 'top-zips';

export interface ChartCounts {
	labels?: (string | string[])[];
	datasets: { label?: string; data: number[] }[];
}

export class ReportChart {
	constructor(
		private readonly heading: Signal<string>,
		private readonly kind: Signal<ChartKind>,
		private readonly counts: Signal<ChartCounts>,
	) {}

	private readonly language = inject(AdminLanguageService);
	private readonly theme = inject(AdminThemeService);
	public readonly type = computed(() =>
		this.kind() === 'totals' || this.kind() === 'zip-totals' ? 'doughnut' as const : 'bar' as const,
	);

	public readonly data = computed(() => {
		const { labels, datasets } = this.counts();
		const translate = (label: string): string => this.language.text(label);
		return {
			labels: labels?.map((label) => Array.isArray(label) ? label.map(translate) : translate(label)),
			datasets: datasets.map((series, index) => {
				const color = datasets.length === 1 ? colors : colors[index % colors.length];
				return {
					...series, label: series.label && translate(series.label),
					backgroundColor: color, borderColor: color, borderWidth: 1,
				};
			}),
		};
	});

	public readonly description = computed(() => {
		const { labels, datasets } = this.data();
		const format = this.language.numberFormat();
		const summary = datasets.map(({ label, data }) => {
			const values = data.map((value, i) => {
				const key = labels?.[i];
				// Multi-line ZIP labels already include the count and localized unit.
				if (Array.isArray(key)) return key.join(' ');
				return [key, format.format(value)].filter(Boolean).join(' ');
			});
			return [label, ...values].filter(Boolean).join(', ');
		});
		return [this.language.text(this.heading()), ...summary].filter(Boolean).join('. ');
	});

	public readonly options = computed(() => {
		const kind = this.kind();
		const ranking = kind === 'referrals' || kind === 'top-zips';
		const hourly = kind === 'check-ins' || kind === 'appointments';
		const dark = this.theme.dark();
		const color = dark ? '#f4f1ed' : '#242321';
		const axis = { ticks: { color }, grid: { color: dark ? '#3c3a38' : '#d8d6d2' }, title: { color } };
		// Keep the usual comparison scale, but never clip an overbooked slot.
		const max = kind === 'appointments' ? Math.max(450, ...this.counts().datasets.flatMap(({ data }) => data)) : undefined;
		return {
			animation: false as const, color, locale: this.language.locale(), responsive: true,
			...(ranking && { indexAxis: 'y' as const, maintainAspectRatio: false, layout: { padding: 0 } }),
			...(this.type() === 'bar' && { scales: {
				x: { ...axis, ...(ranking && { min: 0 }) }, y: { ...axis, min: 0, ...(max && { max }) },
			} }),
			plugins: {
				legend: { display: false, labels: { color } },
				datalabels: {
					display: (ctx: Context): boolean => ctx.dataset.data[ctx.dataIndex] !== 0,
					color: '#fff', font: { size: 12, weight: 'bold' as const }, textShadowBlur: 0, textStrokeWidth: 0,
					anchor: hourly ? 'end' as const : 'start' as const,
					align: kind === 'appointments' ? 'bottom' as const : 'end' as const,
					...(hourly ? {} : { formatter: (value: unknown, ctx: Context): string | string[] => this.formatLabel(value, ctx) }),
				},
			},
		};
	});

	private formatLabel(value: unknown, { chart, dataIndex, dataset }: Context): string | string[] {
		const count = typeof value === 'number' ? this.language.numberFormat().format(value) : '';
		const kind = this.kind();
		if (kind === 'referrals' || kind === 'top-zips') {
			const suffix = kind === 'top-zips' ? ' ' + this.language.text('Shoppers') : '';
			return `${count}${suffix} - ${dataset.label}`;
		}
		const label = chart.data.labels?.[dataIndex];
		const text = Array.isArray(label) || typeof label === 'string' ? label : '';
		if (kind === 'zip-totals') return text;
		return `${count} ${Array.isArray(text) ? text.join(' ') : text}`;
	}
}
