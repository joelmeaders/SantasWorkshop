import { AppointmentChange } from './appointment-change';
import { input, ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { type DateTimeSlot } from '@santashop/models';
import { type AppointmentFeed, TimeSlotPipe } from '@santashop/core';
import { LocalizedDatePipe } from '../../../../shared/pipes/localized-date.pipe';
import { AppointmentOptionsComponent } from '../../appointment-options.component';

@Component({
	selector: 'app-change-datetime-modal',
	templateUrl: './change-datetime-modal.component.html',
	styleUrls: ['./change-datetime-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AppointmentOptionsComponent,
		LocalizedDatePipe, TranslateModule, TimeSlotPipe,
	],
})
export class ChangeDatetimeModalComponent {
	public readonly currentSlot = input<DateTimeSlot>();
	public readonly availableSlots = input<AppointmentFeed>();
	protected readonly change = new AppointmentChange(this.currentSlot, this.availableSlots);
}
