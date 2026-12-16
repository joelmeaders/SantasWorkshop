import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import {
	IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader,
	IonCardTitle, IonIcon, IonItem, IonLabel, IonNote, IonSpinner,
} from '@ionic/angular/standalone';
import type { DateTimeSlot } from '@santashop/models';
import { TimeSlotPipe } from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { calendarOutline, chevronDownOutline, createOutline } from 'ionicons/icons';
import { LocalizedDatePipe } from '../../../../shared/pipes/localized-date.pipe';
import { AppointmentOptionsComponent } from '../../appointment-options.component';
import { availableAppointments } from '../../appointment-availability';

@Component({
	selector: 'app-schedule-card',
	templateUrl: './schedule-card.component.html',
	styleUrls: ['./schedule-card.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AppointmentOptionsComponent,
		LocalizedDatePipe, TimeSlotPipe, TranslateModule, IonBadge, IonButton, IonCard, IonCardContent,
		IonCardHeader, IonCardTitle, IonIcon, IonItem, IonLabel, IonNote, IonSpinner,
	],
})
export class ScheduleCardComponent {
	public readonly dateTimeSlot = input<DateTimeSlot | null | undefined>();
	public readonly slots = input<DateTimeSlot[] | null | undefined>();
	public readonly canChooseDateTime = input(false);
	public readonly busy = input(false);
	public readonly collapsed = input(false);
	public readonly selectRequested = output<DateTimeSlot | undefined>();
	public readonly expanded = signal(false);
	public readonly slotsLoading = computed(() => this.slots() == null);
	private readonly availability = availableAppointments(this.slots);
	public readonly availableSlots = this.availability.slots;
	public readonly availableSlotDays = this.availability.days;

	constructor() {
		addIcons({ calendarOutline, chevronDownOutline, createOutline });
		effect(() => {
			if (typeof window !== 'undefined' && window.location.hash === '#appointment') this.open();
		});
	}

	public open(): void {
		if (this.canChooseDateTime()) this.expanded.set(true);
	}

	public collapse(): void {
		this.expanded.set(false);
	}

	public select(slot: DateTimeSlot): void {
		if (this.busy() || !this.canChooseDateTime()) return;
		const choice = this.availability.choice(slot);
		if (!choice) return;
		this.selectRequested.emit(choice);
		this.collapse();
	}
}
