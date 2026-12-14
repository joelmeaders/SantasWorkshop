import { groupByDay } from '../../../../shared/helpers/schedule';
import { ChangeDetectionStrategy, Component, computed, signal, viewChild } from '@angular/core';
import { provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { reportDate, ReportCell, ReportLabel } from '../../../../shared/helpers/report-export';
import { AnnualReport, reportImports } from '../annual-report';
import { chartTotal, reportColors } from '../report-chart';
import { CheckInAggregatedStats, CheckInDateTimeCount } from '@santashop/models';
import { IonButton, IonIcon, IonSpinner, IonText, IonTitle, IonToolbar } from '@ionic/angular/standalone';
import { ChartConfiguration } from 'chart.js';
import { addIcons } from 'ionicons';
import { refreshSharp } from 'ionicons/icons';
import { CheckInTimingComponent } from './check-in-timing.component';

@Component({
	selector: 'admin-check-in',
	templateUrl: './check-in.page.html',
	styleUrls: ['./check-in.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [provideCharts(withDefaultRegisterables())],
	imports: [...reportImports, CheckInTimingComponent, IonButton, IonIcon, IonSpinner, IonText, IonTitle, IonToolbar],
})
export class CheckInPage extends AnnualReport {
	private readonly timing = viewChild(CheckInTimingComponent);
	private readonly report = this.load(() => this.statsForYear<CheckInAggregatedStats>('checkin'));
	public readonly checkInState = computed(() => {
		const state = this.report();
		return state.status === 'ready' && !state.data ? { status: 'empty' as const } : state;
	});
	private readonly checkInRecord = computed(() => this.report().data);

	public readonly hasData = computed(
		() => this.checkInState().status === 'ready',
	);
	private readonly dateTimeStats = computed(() =>
		[...(this.checkInRecord()?.dateTimeCount ?? [])].sort((a, b) =>
			this.getDateKey(a).localeCompare(this.getDateKey(b)) || a.hour - b.hour,
		),
	);
	public readonly checkinLastUpdated = computed(() =>
		reportDate(this.checkInRecord()?.lastUpdated),
	);
	public readonly hasLegacyDateBuckets = computed(() =>
		this.dateTimeStats().some((entry) => !entry.dateKey),
	);
	public readonly attendanceColumns: ReportLabel[] = [
		{ label: 'Day', description: 'Check-in date in Denver time.' },
		{
			label: 'Hour',
			description: 'Start of the check-in hour, in Denver time.',
		},
		{
			label: 'Shoppers',
			description: 'Shoppers checked in during this hour.',
		},
		{
			label: 'Children',
			description: 'Children included with these shoppers.',
		},
		{
			label: 'Registered ahead',
			description: 'Checked-in shoppers who registered before arriving.',
		},
		{
			label: 'Registered on site',
			description: 'Checked-in shoppers who registered at the shop.',
		},
		{
			label: 'Changed at check-in',
			description:
				'Registrations marked as edited during check-in, before the on-site adjustment.',
		},
	];
	public readonly attendanceRows = computed<ReportCell[][]>(() =>
		this.dateTimeStats()
			.map((entry) => [
				this.getDateKey(entry),
				`${String(entry.hour).padStart(2, '0')}:00`,
				entry.customerCount,
				entry.childCount,
				entry.pregisteredCount,
				entry.customerCount - entry.pregisteredCount,
				entry.modifiedCount,
			]),
	);
	public readonly attendanceTotals = computed(() => [
		'Total',
		'',
		this.totalCustomers(),
		this.totalChildren(),
		this.totalPreregistered(),
		this.onSiteRegistrations(),
		this.total('modifiedCount'),
	]);
	public readonly exportContext = computed<ReportCell[][]>(() => [
		['Year', this.year],
		['Updated at (UTC)', this.checkinLastUpdated()?.toISOString()],
		[
			'Date notes',
			this.hasLegacyDateBuckets()
				? 'Older reports use December when no month was saved'
				: 'Dates use Denver time',
		],
	]);
	private total(field: 'customerCount' | 'childCount' | 'pregisteredCount' | 'modifiedCount'): number {
		return this.dateTimeStats().reduce((sum, row) => sum + row[field], 0);
	}

	public readonly totalCustomers = computed(() => this.total('customerCount'));
	public readonly totalChildren = computed(() => this.total('childCount'));
	public readonly totalPreregistered = computed(() => this.total('pregisteredCount'));
	public readonly onSiteRegistrations = computed(() => this.totalCustomers() - this.totalPreregistered());
	public readonly totalModifiedRegistrations = computed(() =>
		Math.abs(this.total('modifiedCount') - this.onSiteRegistrations()),
	);
	protected readonly counts = [
		{ label: 'Shoppers', value: this.totalCustomers },
		{ label: 'Children', value: this.totalChildren },
		{ label: 'Registered Ahead', value: this.totalPreregistered },
		{ label: 'Registered On Site', value: this.onSiteRegistrations },
		{ label: 'Changes (Adjusted)', value: this.totalModifiedRegistrations, note: 'Difference from on-site registrations.' },
	];

	public readonly graphView = signal<'customerCount' | 'childCount'>(
		'customerCount',
	);
	public readonly viewButtonText = computed(() =>
		this.graphView() === 'customerCount'
			? 'Show children'
			: 'Show shoppers',
	);
	public readonly colorSettings = reportColors();
	public readonly addValues = chartTotal;
	public readonly checkInsByDayHour = computed(() => {
		const view = this.graphView();
		const days = groupByDay(this.dateTimeStats(), (entry) => this.getDateKey(entry));
		return Array.from(days, ([date, entries]) => ({
			datasets: [{
				...this.colorSettings,
				label: this.formatDateKey(date),
				data: entries.map((entry) => entry[view]),
				dataSeriesLabels: entries.map(({ hour }) => `${hour <= 12 ? hour : hour - 12}${hour < 12 ? 'am' : 'pm'}`),
			}],
		}));
	});

	public barChartOptions: ChartConfiguration['options'] = {
		responsive: true,
		scales: { x: {}, y: { min: 0 } },
		plugins: { legend: { display: false }, datalabels: { anchor: 'end', align: 'end' } },
	};

	constructor() {
		super();
		addIcons({ refreshSharp });
	}

	private getDateKey(entry: CheckInDateTimeCount): string {
		const dateKey = entry.dateKey;
		if (
			dateKey &&
			/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(dateKey)
		) {
			return dateKey;
		}

		return `${this.year}-12-${entry.date.toString().padStart(2, '0')}`;
	}

	private formatDateKey(dateKey: string): string {
		const [year, month, day] = dateKey.split('-').map(Number);
		return new Intl.DateTimeFormat(this.language.locale(), {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC',
		}).format(new Date(Date.UTC(year, month - 1, day)));
	}

	public switchView(): void {
		this.graphView.update((view) => view === 'customerCount' ? 'childCount' : 'customerCount');
	}

	public override refresh(): void {
		super.refresh();
		void this.timing()?.load();
	}
}
