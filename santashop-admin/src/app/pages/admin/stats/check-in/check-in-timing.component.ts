import {
	ChangeDetectionStrategy,
	Component,
	InjectionToken,
	Injector,
	computed,
	inject,
	input,
	signal,
} from '@angular/core';
import { FunctionsWrapper } from '@santashop/core/admin';
import type { CheckInTimingSnapshot } from '@santashop/models';
import { IonButton } from '@ionic/angular/standalone';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ReportTableComponent } from '../../../../shared/components/report-table/report-table.component';

export const LOAD_CHECK_IN_TIMING = new InjectionToken<
	(year: number) => Promise<CheckInTimingSnapshot | null>
>('Load check-in timing', {
	factory: () => {
		const injector = inject(Injector);
		return async (year): Promise<CheckInTimingSnapshot | null> => {
			const { data } = await injector
				.get(FunctionsWrapper)
				.callableWrapper<
					{ year: number },
					CheckInTimingSnapshot | null
				>('checkInTiming')({ year });
			return data;
		};
	},
});

@Component({
	selector: 'admin-check-in-timing',
	templateUrl: './check-in-timing.component.html',
	styleUrl: './check-in-timing.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AdminDatePipe, AdminTextPipe, IonButton, ReportTableComponent],
})
export class CheckInTimingComponent {
	private readonly loadTiming = inject(LOAD_CHECK_IN_TIMING);
	public readonly year = input.required<number>();
	public readonly result = signal<CheckInTimingSnapshot | undefined>(
		undefined,
	);
	public readonly state = signal<
		'idle' | 'loading' | 'ready' | 'empty' | 'error'
	>('idle');
	public readonly ranges = [
		'More than 30 minutes early',
		'Over 5, up to 30 minutes early',
		'Within 5 minutes',
		'Over 5, up to 30 minutes late',
		'More than 30 minutes late',
	];
	public readonly dayColumns = [
		'Scheduled day',
		'Matched check-ins',
		'Early',
		'Within 5 minutes',
		'Late',
		'Average minutes from appointment',
	];
	public readonly dayRows = computed(() =>
		(this.result()?.days ?? []).map(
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

	public async load(year: number): Promise<void> {
		if (this.state() === 'loading') return;
		this.state.set('loading');
		this.result.set(undefined);
		try {
			const snapshot = await this.loadTiming(year);
			this.result.set(snapshot ?? undefined);
			this.state.set(snapshot ? 'ready' : 'empty');
		} catch {
			this.state.set('error');
		}
	}
}
