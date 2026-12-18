import { model, ChangeDetectionStrategy, Component, effect, input, output } from '@angular/core';
import type { DateTimeSlot } from '@santashop/models';
import { TimeSlotPipe } from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';
import { LocalizedDatePipe } from '../../../../shared/pipes/localized-date.pipe';
import { AppointmentOptionsComponent } from '../../appointment-options.component';
import { DraftSchedule } from '../../appointment-availability';

@Component({
	selector: 'app-schedule-card',
	templateUrl: './schedule-card.component.html',
	styleUrls: ['./schedule-card.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AppointmentOptionsComponent,
		LocalizedDatePipe, TimeSlotPipe, TranslateModule,
	],
})
export class ScheduleCardComponent {
	public readonly dateTimeSlot = input<DateTimeSlot | null | undefined>();
	public readonly slots = input<DateTimeSlot[] | null | undefined>();
	public readonly canChooseDateTime = input(false);
	public readonly busy = input(false);
	public readonly collapsed = input(false);
	public readonly selectRequested = output<DateTimeSlot | undefined>();
	public readonly expanded = model(false);
	protected readonly schedule = new DraftSchedule(this, slot => this.selectRequested.emit(slot));

	constructor() {
		effect(() => {
			if (typeof window !== 'undefined' && window.location.hash === '#appointment') this.schedule.open();
		});
	}
}
