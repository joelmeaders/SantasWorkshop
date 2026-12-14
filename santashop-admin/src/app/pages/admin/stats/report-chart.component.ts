import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Chart, type ChartConfiguration } from 'chart.js';
import ChartDataLabels, { type Context } from 'chartjs-plugin-datalabels';
import { BaseChartDirective, provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { AdminThemeService } from '../../../shared/preferences/admin-theme.service';

Chart.register(ChartDataLabels);

const colors = ['#a52336', '#326969', '#655080', '#876100', '#47619c', '#9e4b23', '#595959'];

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
	public readonly type = input<'bar' | 'doughnut'>('bar');
	public readonly data = input.required<CountChart>();
	public readonly options = input<ChartConfiguration['options']>();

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
		const format = new Intl.NumberFormat(this.language.locale());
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
		const options = this.options();
		const plugins = options?.plugins;
		const color = this.theme.dark() ? '#f4f1ed' : '#242321';
		const grid = this.theme.dark() ? '#3c3a38' : '#d8d6d2';
		const scales = options?.scales && Object.fromEntries(
			Object.entries(options.scales).map(([name, scale]) => [name, {
				...scale, ticks: { ...scale?.ticks, color }, grid: { ...scale?.grid, color: grid },
				title: { ...(scale && 'title' in scale && scale.title), color },
			}]),
		);
		return {
			...options, animation: false as const, color, locale: this.language.locale(), responsive: true,
			...(scales && { scales }),
			plugins: {
				...plugins,
				legend: { ...plugins?.legend, labels: { ...plugins?.legend?.labels, color } },
				datalabels: {
					...plugins?.datalabels,
					display: plugins?.datalabels?.display ??
						((ctx: Context): boolean => ctx.dataset.data[ctx.dataIndex] !== 0),
					color: '#fff', font: { size: 12, weight: 'bold' as const }, textShadowBlur: 0, textStrokeWidth: 0,
				},
			},
		};
	});
}
