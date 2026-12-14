import { ChangeDetectionStrategy, Component, Input, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
	ModalController, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonList,
	IonListHeader, IonItem, IonLabel, IonText, IonNote, IonAccordionGroup, IonAccordion,
	IonCard, IonCardHeader, IonCardContent,
} from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import type { DateTimeSlot } from '@santashop/models';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { TimeSlotPipe, timestampToDate } from '@santashop/core';
import { LocalizedDatePipe } from '../../../../shared/pipes/localized-date.pipe';
import { availableAppointments, isUpcoming, remainingCapacity } from '../../appointment-availability';

function toSlot(slot: DateTimeSlot): DateTimeSlot {
	return { ...slot, dateTime: timestampToDate(slot.dateTime) };
}

@Component({
	selector: 'app-change-datetime-modal',
	templateUrl: './change-datetime-modal.component.html',
	styleUrls: ['./change-datetime-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonList,
		IonListHeader, IonItem, IonLabel, IonText, IonNote, IonAccordionGroup, IonAccordion,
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

	// Noon UTC preserves the Denver calendar date in the modal's date pipe.
	private readonly byDay = computed(() => new Map(this.availability.days().map(({ key, slots }) =>
		[Date.parse(key + 'T12:00:00Z'), slots] as const,
	)));
	public readonly availableDays = computed(() => [...this.byDay().keys()]);

	public availableSlotsByDay(date: number): DateTimeSlot[] {
		return this.byDay().get(date) ?? [];
	}

	public async cancel(): Promise<void> {
		await this.modalController.dismiss(null, 'cancel');
	}

	public async selectSlot(slot: DateTimeSlot): Promise<void> {
		if (isUpcoming(slot)) await this.modalController.dismiss(slot, 'confirm');
	}

	public spotsRemaining(slot: DateTimeSlot): string {
		const count = remainingCapacity(slot);
		if (!slot.enabled || !count) return 'Unavailable';
		return count === 1 ? '1 spot' : `${count} spots`;
	}

	public isCurrentSlot(slot: DateTimeSlot): boolean {
		const current = this.currentSlotValue();
		return !!current && current.id === slot.id && current.dateTime.getTime() === slot.dateTime.getTime();
	}
}
