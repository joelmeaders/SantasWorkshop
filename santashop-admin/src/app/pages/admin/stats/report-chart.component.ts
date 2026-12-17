import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ArcElement, BarController, BarElement, CategoryScale, DoughnutController, LinearScale, Tooltip } from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { BaseChartDirective, provideCharts } from 'ng2-charts';
import { ReportChart, type ChartKind, type ChartCounts } from './report-chart';

@Component({
	selector: 'admin-report-chart',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [provideCharts({
		registerables: [ArcElement, BarController, BarElement, CategoryScale, DoughnutController, LinearScale, Tooltip, ChartDataLabels],
	})],
	imports: [BaseChartDirective],
	styles: ':host { display: block; }',
	template: `
		<canvas baseChart role="img" [attr.aria-label]="chart.description()" [legend]="false"
			[type]="chart.type()" [data]="chart.data()" [options]="chart.options()"></canvas>
	`,
})
export class ReportChartComponent {
	public readonly heading = input.required<string>();
	public readonly kind = input.required<ChartKind>();
	public readonly data = input.required<ChartCounts>();
	protected readonly chart = new ReportChart(this.heading, this.kind, this.data);
}
