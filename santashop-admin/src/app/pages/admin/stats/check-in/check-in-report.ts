import { FunctionsWrapper } from '@santashop/core/admin';
import { inject, resource, Injectable, computed, signal } from '@angular/core';
import { reportLabel, reportDate, type ReportCell } from '../../../../shared/helpers/report-export';
import { AnnualReport } from '../annual-report';
import { chartHour, chartTotal } from '../report-chart';
import { type CheckInTimingSnapshot, calendarDateKey, groupByDay, CheckInAggregatedStats, CheckInDateTimeCount } from '@santashop/models';

@Injectable()
export class CheckInReport extends AnnualReport {
	private readonly attendance = this.load(this.year, (year) => this.statsForYear<CheckInAggregatedStats>('checkin', year));
	public readonly checkInState = computed(() => {
		const state = this.attendance();
		return state.status === 'ready' && !state.data ? { status: 'empty' as const } : state;
	});
	private readonly checkInRecord = computed(() => this.attendance().data);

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
	public readonly attendanceColumns = [
		reportLabel('Day', 'Check-in date in Denver time.', 'calendar-date'),
		reportLabel('Hour', 'Start of the check-in hour, in Denver time.'),
		reportLabel('Shoppers', 'Shoppers checked in during this hour.'),
		reportLabel('Children', 'Children included with these shoppers.'),
		reportLabel('Registered ahead', 'Checked-in shoppers who registered before arriving.'),
		reportLabel('Registered on site', 'Checked-in shoppers who registered at the shop.'),
		reportLabel('Changed at check-in', 'Registrations marked as edited during check-in, before the on-site adjustment.'),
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
		...this.reportContext(this.checkinLastUpdated()),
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
	public readonly counts = [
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
	public readonly addValues = chartTotal;
	public readonly checkInsByDayHour = computed(() => {
		const view = this.graphView();
		const days = groupByDay(this.dateTimeStats(), (entry) => this.getDateKey(entry));
		return Array.from(days, ([date, entries]) => ({
			labels: entries.map(({ hour }) => chartHour(hour)),
			datasets: [{ label: this.language.calendarDate(date), data: entries.map((entry) => entry[view]) }],
		}));
	});

	private getDateKey(entry: CheckInDateTimeCount): string {
		return entry.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(entry.dateKey)
			? entry.dateKey
			: calendarDateKey({ year: this.year(), month: 12, day: entry.date });
	}

	public switchView(): void {
		this.graphView.update((view) => view === 'customerCount' ? 'childCount' : 'customerCount');
	}

	private readonly functions = inject(FunctionsWrapper);
	public readonly timing = resource({
		params: () => this.year() === this.programYear ? this.programYear : undefined,
		loader: async ({ params: year }) => {
			const { data } = await this.functions.callableWrapper<{ year: number }, CheckInTimingSnapshot | null>(
				'checkInTiming',
			)({ year });
			return data;
		},
	});
	public readonly arrivalTimes = computed(() => this.timing.hasValue() ? this.timing.value() : undefined);

	public readonly dayRows = computed(() =>
		(this.arrivalTimes()?.days ?? []).map(
			({ date, paired, early, onTime, late, meanMinutes }) => [
				date,
				paired,
				early,
				onTime,
				late,
				meanMinutes > 0 ? '+' + meanMinutes : String(meanMinutes),
			],
		),
	);
	public override refresh(): void {
		super.refresh();
		this.timing.reload();
	}
}
