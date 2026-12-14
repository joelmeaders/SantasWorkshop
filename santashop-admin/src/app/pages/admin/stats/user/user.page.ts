import { ChangeDetectionStrategy, Component, computed, type Signal } from '@angular/core';
import { provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { reportDate, ReportCell, ReportLabel } from '../../../../shared/helpers/report-export';
import { AnnualReport, reportImports } from '../annual-report';
import { reportLabels, sortByCount, totalCount } from '../report-chart';
import { IonToolbar } from '@ionic/angular/standalone';
import { Chart, ChartConfiguration } from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { UserStats } from '@santashop/models';

Chart.register(ChartDataLabels);

interface Ranking {
	rows: Signal<(string | number)[][]>;
	total: Signal<(string | number)[]>;
	chart: Signal<{ label: string; data: number[] }[]>;
}

@Component({
	selector: 'admin-user',
	templateUrl: './user.page.html',
	styleUrls: ['./user.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [provideCharts(withDefaultRegisterables())],
	imports: [...reportImports, IonToolbar],
})
export class UserPage extends AnnualReport {
	public readonly state = this.load(() => this.statsForYear<UserStats>('user'));
	public readonly userRecord = computed(() => this.state().data);

	public readonly referralColumns: ReportLabel[] = [
		{
			label: 'How they heard about us',
			description: 'The source each shopper chose when signing up.',
		},
		{
			label: 'Shoppers',
			description: 'Shopper profiles with this answer.',
		},
	];
	public readonly zipColumns: ReportLabel[] = [
		{
			label: 'ZIP code',
			description: 'Home ZIP code from the shopper profile.',
		},
		{
			label: 'Shoppers',
			description: 'Shopper profiles with this ZIP code.',
		},
	];
	public readonly signupColumns: ReportLabel[] = [
		{
			label: 'Profile created',
			description: 'Day the shopper profile was created, in Denver time.',
		},
		{
			label: 'Shoppers',
			description: 'Highest saved count for this profile creation day.',
		},
	];
	private ranking<T extends { count: number }>(
		source: () => T[] | undefined, label: (row: T) => string,
	): Ranking {
		const ranked = computed(() => sortByCount(source()));
		return {
			rows: computed(() => ranked().map((row) => [label(row) || 'Unknown', row.count])),
			total: computed(() => ['Total', totalCount(ranked())]),
			chart: computed(() => ranked().slice(0, 10).map((row) => ({ label: label(row), data: [row.count] }))),
		};
	}

	private readonly referrals = this.ranking(() => this.userRecord()?.referrerCount, (row) => row.referrer);
	private readonly zips = this.ranking(() => this.userRecord()?.zipCodeCount, (row) => row.zip);
	public readonly referralRows = this.referrals.rows;
	public readonly zipRows = this.zips.rows;
	public readonly referralTotal = this.referrals.total;
	public readonly zipTotal = this.zips.total;
	public readonly referrers = this.referrals.chart;
	public readonly zipCodes = this.zips.chart;

	public readonly signupRows = computed(() =>
		[...(this.userRecord()?.dailySignups ?? [])]
			.sort((a, b) => a.dateKey.localeCompare(b.dateKey))
			.map((entry) => [entry.dateKey, entry.count]),
	);
	public readonly exportContext = computed<ReportCell[][]>(() => [
		['Year', this.year],
		[
			'Updated at (UTC)',
			reportDate(this.userRecord()?.calculatedAt)?.toISOString(),
		],
		[
			'Includes',
			this.userRecord()?.population === 'all-users'
				? 'All saved shopper profiles'
				: 'Older totals may leave out shoppers without a ZIP code or referral',
		],
	]);
	public readonly signupExportContext = computed<ReportCell[][]>(() => [
		['Year', this.year],
		[
			'Updated at (UTC)',
			reportDate(this.userRecord()?.calculatedAt)?.toISOString(),
		],
		[
			'Includes',
			'Highest saved shopper count for each profile creation day, including profiles later removed',
		],
		[
			'Counting notes',
			'Profiles removed before a report ran are not counted. Saved daily counts may exceed the current shopper total.',
		],
		[
			'Shopper profiles with missing creation dates',
			this.userRecord()?.signupDatesUnavailable,
		],
		[
			'Shopper profiles created in other years',
			this.userRecord()?.signupDatesOutsideProgramYear,
		],
	]);

	public barChartOptions = this.horizontalChart(false);
	public zipCodeChartOptions = this.horizontalChart(true);

	protected readonly breakdowns = [
		{
			title: 'How Shoppers Heard About Us', help: 'The ten most common answers.',
			caption: 'Shopper referrals', file: 'shopper-referrals-', columns: this.referralColumns,
			data: this.referrals, options: this.barChartOptions,
		},
		{
			title: 'Top 10 ZIP Codes', caption: 'Shopper ZIP codes', file: 'shopper-zip-codes-',
			columns: this.zipColumns, data: this.zips, options: this.zipCodeChartOptions,
		},
	];

	private horizontalChart(showShoppers: boolean): ChartConfiguration['options'] {
		return {
			responsive: true,
			maintainAspectRatio: false,
			indexAxis: 'y',
			scales: { x: { min: 0 }, y: { min: 0 } },
			layout: { padding: 0 },
			plugins: {
				legend: { display: false },
				datalabels: {
					...reportLabels,
					formatter: (_, ctx): string => {
						const value = ctx.dataset.data[0];
						const count = typeof value === 'number' ? new Intl.NumberFormat(this.language.locale()).format(value) : '';
						const suffix = showShoppers ? ` ${this.language.text('Shoppers')}` : '';
						return `${count}${suffix} - ${ctx.dataset.label}`;
					},
				},
			},
		};
	}
}
