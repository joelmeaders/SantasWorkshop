import { groupByDay } from '../../../../shared/helpers/schedule';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { reportDate, ReportCell, ReportLabel } from '../../../../shared/helpers/report-export';
import { AnnualReport, reportImports } from '../annual-report';
import { chartTotal, reportColors, reportLabels, sortByCount, totalCount } from '../report-chart';
import { IonTitle } from '@ionic/angular/standalone';
import { timestampToDate } from '@santashop/core/admin/firestore';
import {
	COLLECTION_SCHEMA, DateTimeSlot, EVENT_TIME_ZONE, RegistrationStats, ScheduleStats, getZonedDateParts,
} from '@santashop/models';
import { Chart, ChartConfiguration, ChartData } from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { where } from 'firebase/firestore/lite';
import { forkJoin, of } from 'rxjs';
import { AdminNumberPipe } from '../../../../shared/preferences/admin-number.pipe';

Chart.register(ChartDataLabels);

const ordinal = new Intl.PluralRules('en', { type: 'ordinal' });

function byDay<T extends { date: Date }>(rows: T[]): Map<number, T[]> {
	return groupByDay(rows, (row) => getZonedDateParts(row.date).day);
}

@Component({
	selector: 'admin-registration',
	templateUrl: './registration.page.html',
	styleUrls: ['./registration.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [provideCharts(withDefaultRegisterables())],
	imports: [...reportImports, AdminNumberPipe, IonTitle],
})
export class RegistrationPage extends AnnualReport {
	public readonly state = this.load(() => forkJoin({
		registration: this.statsForYear<RegistrationStats>('registration'),
		schedule: this.statsForYear<ScheduleStats>('schedule'),
		// The annual reset removes slots. Saved statistics don't include appointment limits.
		slots: this.year === this.programYear
			? this.httpService.collection<DateTimeSlot>(COLLECTION_SCHEMA.dateTimeSlots)
				.readMany([where('programYear', '==', this.year)], 'id')
			: of<DateTimeSlot[]>([]),
	}));

	public readonly operational = computed(
		() => this.state().data?.registration?.operational,
	);
	public readonly outcomeRows = computed<ReportCell[][]>(() => {
		const data = this.operational();
		if (!data) return [];
		const rows: [string, string, ReportCell][] = [
			[
				'All registrations',
				'All saved registrations for this year, including unfinished and canceled registrations.',
				data.registrationRecords,
			],
			[
				'Completed',
				'Submitted registrations that have not been canceled.',
				data.submittedRegistrations,
			],
			[
				'Not finished',
				'Registrations that have not been submitted or canceled.',
				data.draftRegistrations,
			],
			[
				'Canceled',
				'Registrations currently marked as canceled.',
				data.cancelledRegistrations,
			],
			[
				'Times canceled',
				'Every saved cancellation, including repeat cancellations of the same registration.',
				data.recordedCancellationEvents,
			],
			[
				'Checked in',
				'Completed registrations with a recorded check-in.',
				data.checkedInRegistrations,
			],
			[
				'Completion rate',
				'Completed registrations as a share of all saved registrations.',
				this.formatRate(data.completionRate),
			],
			[
				'Past appointments',
				'Completed, uncanceled appointments before the report update day (Denver time).',
				data.pastAppointmentRegistrations,
			],
			[
				'Attended',
				'Past appointments with a recorded check-in.',
				data.attendedPastAppointments,
			],
			[
				'No check-in recorded',
				'Past appointments without a recorded check-in. This does not confirm a no-show.',
				data.unconfirmedPastAppointments,
			],
			[
				'Check-in status missing',
				'Past appointments whose older records do not include a check-in status.',
				data.attendanceStatusUnavailable,
			],
			[
				'Attendance rate',
				'Past appointments with a check-in, divided by all past appointments.',
				this.formatRate(data.attendanceRate),
			],
			[
				'Appointment missing',
				'Completed registrations without a valid appointment in this year.',
				data.missingAppointmentRegistrations,
			],
			[
				'Submission date needs review',
				'Registrations with an unreadable submission date or a date after this report update.',
				data.invalidSubmissionDates,
			],
		];
		return rows.map(([label, description, value]) => [
			{ label, description },
			value,
		]);
	});
	public readonly appointmentColumns: ReportLabel[] = [
		{
			label: 'Appointment',
			description: 'Scheduled date and time in Denver.',
		},
		{
			label: 'Registrations',
			description: 'Registrations booked for this appointment.',
		},
	];
	public readonly zipColumns: ReportLabel[] = [
		{
			label: 'ZIP code',
			description: 'Home ZIP code from the registration.',
		},
		{
			label: 'Shoppers',
			description: 'Completed registrations with this ZIP code.',
		},
		{
			label: 'Children',
			description: 'Children included in those registrations.',
		},
	];
	public readonly snapshotColumns: ReportLabel[] = [
		{
			label: 'Day',
			description: 'Day this report was saved, in Denver time.',
		},
		{
			label: 'Report updated',
			description: 'Time the totals were calculated (UTC).',
		},
		{
			label: 'All registrations',
			description: 'All registrations saved that day.',
		},
		{ label: 'Completed', description: 'Submitted and not canceled.' },
		{
			label: 'Not finished',
			description: 'Not yet submitted or canceled.',
		},
		{ label: 'Canceled', description: 'Marked as canceled that day.' },
		{
			label: 'Checked in',
			description: 'Completed registrations with a check-in.',
		},
		{
			label: 'Completion rate',
			description:
				'Completed registrations divided by all registrations.',
		},
	];
	public readonly snapshotRows = computed<ReportCell[][]>(() =>
		[...(this.state().data?.registration?.dailySnapshots ?? [])]
			.sort((a, b) => a.dateKey.localeCompare(b.dateKey))
			.map((entry) => [
				entry.dateKey,
				reportDate(entry.calculatedAt)?.toISOString(),
				entry.registrationRecords,
				entry.submittedRegistrations,
				entry.draftRegistrations,
				entry.cancelledRegistrations,
				entry.checkedInRegistrations,
				this.formatRate(entry.completionRate),
			]),
	);
	private readonly registrationStats = computed<RegistrationStats>(() => this.state().data?.registration ?? {
		completedRegistrations: 0, dateTimeCount: [], zipCodeCount: [],
	});
	private readonly zipCodes = computed(() => sortByCount(this.registrationStats().zipCodeCount));
	public readonly zipRows = computed(() => this.zipCodes().map((row) => [String(row.zip), row.count, row.childCount]));
	public readonly zipTotals = computed(() => [
		'Total', totalCount(this.zipCodes()), this.zipCodes().reduce((sum, row) => sum + row.childCount, 0),
	]);

	private appointments(locale: string): ReportCell[][] {
		const formatter = new Intl.DateTimeFormat(locale, {
			timeZone: EVENT_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short',
		});
		return this.familiesBySlots().map((row) => [formatter.format(row.date), row.count]);
	}

	public readonly appointmentRows = computed(() => this.appointments('en-US'));
	public readonly appointmentDisplayRows = computed(() => this.appointments(this.language.locale()));
	public readonly appointmentTotals = computed(() => ['Total', totalCount(this.familiesBySlots())]);

	private exportContext(schedule?: ScheduleStats): ReportCell[][] {
		const source = schedule ?? this.state().data?.registration;
		return [
			['Year', this.year],
			['Source', schedule ? 'Saved appointment totals' : 'Nightly registration report'],
			['Updated at (UTC)', reportDate(source?.calculatedAt)?.toISOString()],
		];
	}

	public readonly registrationExportContext = computed(() => this.exportContext());
	public readonly appointmentExportContext = computed(() => this.exportContext(this.state().data?.schedule));

	private formatRate(value: number | undefined): string | undefined {
		return value !== undefined && Number.isFinite(value) ? (value * 100).toFixed(1) + '%' : undefined;
	}

	public readonly hasScheduleData = computed(() => {
		const data = this.state().data;
		return !!data?.schedule || !!data?.slots.length;
	});
	public readonly registrationCount = computed(() => this.registrationStats().completedRegistrations);
	public readonly registrationCountBySchedule = computed(() => {
		const saved = this.state().data?.schedule;
		return saved ? totalCount(saved.dateTimeCounts) : this.registrationCount();
	});
	public readonly childCount = computed(() =>
		this.registrationStats().dateTimeCount.reduce((sum, row) => sum + row.childCount, 0),
	);
	public readonly childrenPerCustomer = computed(() =>
		this.registrationCount() ? this.childCount() / this.registrationCount() : 0,
	);
	protected readonly counts = [
		{ label: 'Registrations', value: this.registrationCountBySchedule, showZero: true },
		{ label: 'Children', value: this.childCount },
		{ label: 'Children per Shopper', value: this.childrenPerCustomer, decimal: true },
	];

	private readonly stats = computed(() => this.registrationStats().dateTimeCount.map((slot) => slot.stats));
	public readonly statsNull = computed(() =>
		!this.stats().length || this.stats().some((stats) => !stats?.girls || !stats?.boys || !stats?.infants),
	);
	public readonly girlBoyInfantCounts = computed(() =>
		(['girls', 'boys', 'infants'] as const).map((group) => {
			const stats = this.stats();
			if (stats.some((entry) => !entry?.[group])) return 0;
			return stats.reduce((total, entry) => total + entry[group].total, 0);
		}),
	);
	public readonly colorSettings = reportColors();
	protected readonly groupChart = computed(() => ({
		datasets: [{ ...this.colorSettings, data: this.girlBoyInfantCounts() }],
		labels: ['Girls', 'Boys', 'Infants'],
	}));

	public readonly familiesBySlots = computed(() => {
		const data = this.state().data;
		const rows = data?.schedule?.dateTimeCounts ?? data?.registration?.dateTimeCount ?? [];
		return rows.map((row) => ({ date: timestampToDate(row.dateTime), count: row.count }))
			.sort((a, b) => Number(a.date) - Number(b.date));
	});
	public readonly getTotalCount = chartTotal;

	private shopDays(): number[] {
		return this.schedule.find((s) => s.year === this.year)?.days ?? [];
	}

	private friendlyDay(day: number): string {
		if (this.language.language() === 'es') return this.language.text('Day {{day}}', { day });
		switch (ordinal.select(day)) {
			case 'one': return day + 'st';
			case 'two': return day + 'nd';
			case 'few': return day + 'rd';
			default: return day + 'th';
		}
	}

	public readonly familiesBySlotsChartData = computed(() => {
		const groups = byDay(this.familiesBySlots());
		return this.shopDays().map((day) => ({
			datasets: [{
				...this.colorSettings, label: this.friendlyDay(day),
				data: (groups.get(day) ?? []).map((row) => row.count),
			}],
		}));
	});

	public readonly topTenZipCodesCountData = computed<ChartData<'pie', number[], string | string[]>>(() => {
		const sorted = this.zipCodes();
		const data = sorted.slice(0, 4).map((row) => ({ zip: String(row.zip), count: row.count }));
		if (sorted.length > 4) data.push({ zip: 'Other', count: totalCount(sorted.slice(4)) });
		return {
			labels: data.map(({ zip, count }) => [zip, this.language.text('{{count}} Shoppers', { count })]),
			datasets: [{ ...this.colorSettings, data: data.map((row) => row.count) }],
		};
	});

	public readonly capacityByDay = computed<DayCapacityChart[]>(() => {
		const slots = this.state().data?.slots;
		if (this.year !== this.programYear || !slots?.length) return [];
		const days = byDay(slots.map((slot) => ({ ...slot, date: timestampToDate(slot.dateTime) }))
			.sort((a, b) => Number(a.date) - Number(b.date)));
		return this.shopDays().map((day) => {
			const appointments = days.get(day) ?? [];
			const dateLabel = appointments[0]?.date.toLocaleDateString('en-US', {
				timeZone: EVENT_TIME_ZONE, month: 'short', day: 'numeric',
			}) ?? '';
			const total = appointments.reduce((sum, slot) => sum + (slot.maxSlots ?? 0), 0);
			const used = appointments.reduce((sum, slot) => sum + (slot.slotsReserved ?? 0), 0);
			const booked = Math.min(used, total);
			const remaining = Math.max(total - booked, 0);
			const overflow = Math.max(used - total, 0);
			return {
				label: this.friendlyDay(day), dateLabel, total, used, remaining, overflow,
				percent: total === 0 ? 0 : (used / total) * 100,
				chartData: {
					labels: ['Used', overflow ? 'Overflow' : 'Remaining'],
					datasets: [{
						data: [booked, overflow || remaining],
						backgroundColor: [
							'rgba(63, 81, 181, 0.85)',
							overflow ? 'rgba(255, 99, 132, 0.85)' : 'rgba(102, 187, 106, 0.8)',
						],
						borderColor: ['#ffffff', '#ffffff'],
						borderWidth: 1,
					}],
				},
			};
		});
	});

	public zipCodeOptions: ChartConfiguration['options'] = {
		responsive: true,
		plugins: {
			datalabels: {
				...reportLabels,
				formatter: (_, ctx) => ctx.chart.data.labels?.[ctx.dataIndex] ?? '',
			},
		},
	};

	public chartOptions: ChartConfiguration['options'] = {
		responsive: true,
		plugins: {
			datalabels: {
				...reportLabels,
				formatter: (value, ctx) => {
					const label = ctx.chart.data.labels?.[ctx.dataIndex];
					const text = Array.isArray(label) ? label.join(' ') : typeof label === 'string' ? label : '';
					const count = typeof value === 'number' ? new Intl.NumberFormat(this.language.locale()).format(value) : '';
					return `${count} ${text}`;
				},
			},
		},
	};

	public barChartOptions: ChartConfiguration['options'] = {
		responsive: true,
		scales: { x: {}, y: { min: 0, max: 450 } },
		plugins: {
			legend: { display: false },
			datalabels: { ...reportLabels, anchor: 'end', align: 'bottom' },
		},
	};
}

interface DayCapacityChart {
	label: string;
	dateLabel: string;
	percent: number;
	used: number;
	total: number;
	remaining: number;
	overflow: number;
	chartData: ChartData<'doughnut', number[], string | string[]>;
}
