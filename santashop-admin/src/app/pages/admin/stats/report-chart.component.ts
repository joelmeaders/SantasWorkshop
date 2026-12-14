import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Chart } from 'chart.js';
import ChartDataLabels, { type Context } from 'chartjs-plugin-datalabels';
import { BaseChartDirective, provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { AdminThemeService } from '../../../shared/preferences/admin-theme.service';

Chart.register(ChartDataLabels);

const colors = ['#a52336', '#326969', '#655080', '#876100', '#47619c', '#9e4b23', '#595959'];

type ReportChart = 'check-ins' | 'appointments' | 'totals' | 'zip-totals' | 'referrals' | 'top-zips';

interface CountChart {
	labels?: (string | string[])[];
	datasets: { label?: string; data: number[] }[];
}

@Component({
	selector: 'admin-report-chart',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [provideCharts(withDefaultRegisterables())],
	imports: [BaseChartDirective],
	styles: ':host { display: block; }',
	template: `
		<canvas baseChart role="img" [attr.aria-label]="description()" [legend]="false"
			[type]="type()" [data]="chartData()" [options]="chartOptions()"></canvas>
	`,
})
export class ReportChartComponent {
	private readonly language = inject(AdminLanguageService);
	private readonly theme = inject(AdminThemeService);
	public readonly heading = input.required<string>();
	public readonly kind = input.required<ReportChart>();
	public readonly data = input.required<CountChart>();
	public readonly type = computed(() =>
		this.kind() === 'totals' || this.kind() === 'zip-totals' ? 'doughnut' as const : 'bar' as const,
	);

	public readonly chartData = computed(() => {
		const { labels, datasets } = this.data();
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
		const { labels, datasets } = this.chartData();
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

	public readonly chartOptions = computed(() => {
		const kind = this.kind();
		const ranking = kind === 'referrals' || kind === 'top-zips';
		const hourly = kind === 'check-ins' || kind === 'appointments';
		const dark = this.theme.dark();
		const color = dark ? '#f4f1ed' : '#242321';
		const axis = { ticks: { color }, grid: { color: dark ? '#3c3a38' : '#d8d6d2' }, title: { color } };
		// Keep the usual comparison scale, but never clip an overbooked slot.
		const max = kind === 'appointments' ? Math.max(450, ...this.data().datasets.flatMap(({ data }) => data)) : undefined;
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
