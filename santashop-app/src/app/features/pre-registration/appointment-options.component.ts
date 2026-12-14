import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import {
	IonAccordion, IonAccordionGroup, IonItem, IonLabel, IonList, IonNote, IonText,
} from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { TimeSlotPipe } from '@santashop/core';
import type { DateTimeSlot } from '@santashop/models';
import { LocalizedDatePipe } from '../../shared/pipes/localized-date.pipe';
import { type AppointmentDay, sameAppointment } from './appointment-availability';

@Component({
	selector: 'app-appointment-options',
	changeDetection: ChangeDetectionStrategy.OnPush,
	templateUrl: './appointment-options.component.html',
	styleUrl: './appointment-options.component.scss',
	imports: [
		IonAccordion, IonAccordionGroup, IonItem, IonLabel, IonList, IonNote, IonText,
		LocalizedDatePipe, TimeSlotPipe, TranslateModule,
	],
})
export class AppointmentOptionsComponent {
	public readonly days = input.required<AppointmentDay[]>();
	public readonly changing = input(false);
	public readonly current = input<DateTimeSlot>();
	public readonly busy = input(false);
	public readonly chosen = output<DateTimeSlot>();
	protected readonly sameAppointment = sameAppointment;
}
