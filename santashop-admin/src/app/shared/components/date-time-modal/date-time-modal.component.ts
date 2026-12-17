import { type AppointmentFeed } from '@santashop/core/admin/firestore';
import { StaffAppointmentChange } from './staff-appointment-change';
import { AdminTimeSlotPipe } from '../../preferences/admin-time-slot.pipe';
import { AdminDatePipe } from '../../preferences/admin-date.pipe';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { input, ChangeDetectionStrategy, Component } from '@angular/core';
import { type DateTimeSlot } from '@santashop/models';

@Component({
	selector: 'admin-date-time-modal',
	templateUrl: './date-time-modal.component.html',
	styleUrls: ['./date-time-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTimeSlotPipe, AdminTextPipe, AdminDatePipe,
	],
})
export class DateTimeModalComponent {
	public readonly currentSlot = input<DateTimeSlot>();
	public readonly availableSlots = input<AppointmentFeed>();
	protected readonly change = new StaffAppointmentChange(this.currentSlot, this.availableSlots);
}
