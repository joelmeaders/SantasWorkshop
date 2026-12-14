import { ChangeDetectionStrategy, Component, Input, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
	ModalController, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
	IonListHeader, IonLabel, IonText,
	IonCard, IonCardHeader, IonCardContent,
} from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import type { DateTimeSlot } from '@santashop/models';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { TimeSlotPipe, timestampToDate } from '@santashop/core';
import { LocalizedDatePipe } from '../../../../shared/pipes/localized-date.pipe';
import { AppointmentOptionsComponent } from '../../appointment-options.component';
import { availableAppointments, sameAppointment } from '../../appointment-availability';

function toSlot(slot: DateTimeSlot): DateTimeSlot {
	return { ...slot, dateTime: timestampToDate(slot.dateTime) };
}

@Component({
	selector: 'app-change-datetime-modal',
	templateUrl: './change-datetime-modal.component.html',
	styleUrls: ['./change-datetime-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AppointmentOptionsComponent,
		IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
		IonListHeader, IonLabel, IonText,
		IonCard, IonCardHeader, IonCardContent, LocalizedDatePipe, TranslateModule, TimeSlotPipe,
	],
})
export class ChangeDatetimeModalComponent {
	private readonly modalController = inject(ModalController);
	public readonly currentSlotValue = signal<DateTimeSlot | undefined>(undefined);
	private readonly availableSlotsInput = signal<Observable<DateTimeSlot[]> | undefined>(undefined);

	@Input()
	public set currentSlot(value: DateTimeSlot) {
		this.currentSlotValue.set(value && toSlot(value));
	}

	@Input()
	public set availableSlots(value: Observable<DateTimeSlot[]>) {
		this.availableSlotsInput.set(value);
	}

	// Replace a live feed without losing the distinction between pending, empty and failed.
	private readonly state = toSignal(toObservable(this.availableSlotsInput).pipe(
		switchMap((slots$) => slots$ ? slots$.pipe(
			map((slots) => slots.map(toSlot)),
			startWith(undefined),
			catchError(() => of(null)),
		) : of(undefined)),
	));
	public readonly loading = computed(() => this.state() === undefined);
	public readonly loadFailed = computed(() => this.state() === null);
	private readonly availability = availableAppointments(this.state);
	public readonly filteredSlots = this.availability.slots;
	public readonly hasAlternatives = computed(() => this.filteredSlots().some((slot) => !this.isCurrentSlot(slot)));

	public readonly availableDays = this.availability.days;

	public async cancel(): Promise<void> {
		await this.modalController.dismiss(null, 'cancel');
	}

	public async selectSlot(slot: DateTimeSlot): Promise<void> {
		const choice = this.availability.choice(slot);
		if (choice && !this.isCurrentSlot(choice)) await this.modalController.dismiss(choice, 'confirm');
	}

	public isCurrentSlot(slot: DateTimeSlot): boolean {
		return sameAppointment(this.currentSlotValue(), slot);
	}
}
