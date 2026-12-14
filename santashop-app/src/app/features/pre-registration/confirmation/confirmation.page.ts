import {
	ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, viewChild, signal, type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AnalyticsWrapper, trackAnalyticsOperation, ErrorHandlerService, AppStateService, TimeSlotPipe } from '@santashop/core';
import {
	ModalController, IonContent, IonGrid, IonRow, IonCol, IonCard, IonText, IonButton, IonItem,
} from '@ionic/angular/standalone';
import { CustomerDialogs } from '../../../shared/customer-dialogs';
import { requiresAppointmentReview } from '../appointment-availability';
import { IError, DateTimeSlot, sameAppointment } from '@santashop/models';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { PreRegistrationService } from '../../../core';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { RegistrationChildrenComponent } from '../registration-children.component';
import { ChangeDatetimeModalComponent } from './change-datetime-modal/change-datetime-modal.component';
import { DateTimeSlotsService } from './date-time-slots.service';

type TicketChange =
	| { operation: 'registration_cancel' }
	| { operation: 'appointment_change'; slot: DateTimeSlot };

@Component({
	selector: 'app-confirmation',
	templateUrl: './confirmation.page.html',
	styleUrls: ['./confirmation.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [DateTimeSlotsService],
	imports: [
		RegistrationChildrenComponent, LocalizedDatePipe, TimeSlotPipe, TranslateModule,
		IonContent, IonGrid, IonRow, IonCol, IonCard, IonText, IonButton, IonItem,
	],
})
export class ConfirmationPage {
	public readonly mutationPending = signal(false);
	private intentUid?: string;
	private cancellationId?: string;
	private appointmentIntent?: { mutationId: string; slot: DateTimeSlot };

	public readonly viewService = inject(PreRegistrationService);
	private readonly destroyRef = inject(DestroyRef);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly modalController = inject(ModalController);
	private readonly router = inject(Router);
	private readonly errorHandler = inject(ErrorHandlerService);
	private readonly translateService = inject(TranslateService);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly appStateService = inject(AppStateService);
	private readonly dateTimeService = inject(DateTimeSlotsService);
	private readonly content = viewChild.required(IonContent);
	private readonly eventInformation =
		viewChild.required<ElementRef<HTMLElement>>('eventInformation');

	public readonly qrCode = toSignal(this.viewService.qrCode$);
	public readonly dateTimeSlot = toSignal(this.viewService.dateTimeSlot$);
	public readonly children = toSignal(this.viewService.children$, { initialValue: [] });
	private readonly hasCheckedIn = toSignal(this.viewService.hasCheckedIn$);
	private readonly allowChange = toSignal(this.appStateService.allowChangeRegistration$, { initialValue: false });
	private readonly allowCancel = toSignal(this.appStateService.allowCancelRegistration$, { initialValue: false });
	public readonly allowChangeRegistration = computed(() => this.allowChange() && this.hasCheckedIn() === false);
	public readonly allowCancelRegistration = computed(() => this.allowCancel() && this.hasCheckedIn() === false);

	protected readonly maps = [
		{ name: 'EVENT_INFO.GOOGLE_MAPS', directions: 'https://www.google.com/maps/dir/?api=1&destination=' },
		{ name: 'EVENT_INFO.APPLE_MAPS', directions: 'https://maps.apple.com/?daddr=' },
	];

	public get encodedEventAddress(): string {
		return encodeURIComponent(
			[
				this.translateService.instant('EVENT_INFO.EVENT_ADDRESS1'),
				this.translateService.instant('EVENT_INFO.EVENT_ADDRESS2'),
			].join(', '),
		);
	}

	public async showEventInformation(): Promise<void> {
		const target = this.eventInformation().nativeElement;
		const content = this.content();
		const scrollElement = await content.getScrollElement();
		const top =
			scrollElement.scrollTop +
			target.getBoundingClientRect().top -
			scrollElement.getBoundingClientRect().top;
		const reduceMotion = window.matchMedia(
			'(prefers-reduced-motion: reduce)',
		).matches;
		await content.scrollToPoint(undefined, top, reduceMotion ? 0 : 300);
		target.focus({ preventScroll: true });
	}

	public async undoRegistration(): Promise<void> {
		await this.updateTicket(this.allowCancelRegistration, async () => {
			const confirmed = await this.dialogs.confirm({
				header: 'CONFIRMATION.ARE_YOU_SURE', message: 'CONFIRMATION.CONFIRM_CANCELLATION_MSG',
				cancel: 'COMMON.GO_BACK', confirm: 'COMMON.CONFIRM', emphasize: 'cancel',
			});
			return confirmed ? { operation: 'registration_cancel' } : undefined;
		});
	}

	public async changeRegistration(): Promise<void> {
		if (this.hasCheckedIn()) {
			await this.dialogs.notify('COMMON.ERROR', 'CONFIRMATION.CANNOT_CHANGE_AFTER_CHECKIN');
			return;
		}
		await this.updateTicket(this.allowChangeRegistration, async (currentSlot) => {
			const modal = await this.modalController.create({
				component: ChangeDatetimeModalComponent,
				componentProps: { currentSlot, availableSlots: this.dateTimeService.availableSlots$ },
			});
			await modal.present();
			const { data, role } = await modal.onDidDismiss<DateTimeSlot>();
			return role === 'confirm' && data ? { operation: 'appointment_change', slot: data } : undefined;
		});
	}

	private async updateTicket(
		allowed: Signal<boolean>, review: (current: DateTimeSlot) => Promise<TicketChange | undefined>,
	): Promise<void> {
		if (this.mutationPending() || !allowed()) return;
		const current = this.dateTimeSlot();
		if (!current?.dateTime) {
			await this.errorHandler.handleError({ message: 'Unable to load registration information' } as IError);
			return;
		}

		const uid = this.viewService.currentIdentityKey;
		const sameAccount = (): boolean => !this.destroyRef.destroyed && uid === this.viewService.currentIdentityKey;
		const canSave = (): boolean => {
			const latest = this.dateTimeSlot();
			return sameAccount() && allowed() && !!latest?.dateTime && sameAppointment(latest, current);
		};
		if (uid !== this.intentUid) {
			this.intentUid = uid;
			this.cancellationId = undefined;
			this.appointmentIntent = undefined;
		}
		this.mutationPending.set(true);
		try {
			const change = await review(current);
			if (!change || !canSave()) return;
			const message = change.operation === 'appointment_change'
				? 'CONFIRMATION.UPDATING_REGISTRATION' : 'CONFIRMATION.CANCELLING_REGISTRATION';
			const saved = await this.dialogs.whileLoading(this.translateService.instant(message), async () => {
				if (!canSave()) return false;
				await trackAnalyticsOperation(this.analytics, change.operation, () => this.send(change));
				return true;
			});
			if (saved && sameAccount()) await this.showSuccess(change);
		} catch (error) {
			if (!sameAccount()) return;
			const problem = requiresAppointmentReview(error)
				? { message: this.translateService.instant('OVERVIEW.APPOINTMENT_REVIEW_REQUIRED') } : error;
			await this.errorHandler.handleError(problem as IError);
		} finally {
			this.mutationPending.set(false);
		}
	}

	// Allocate IDs only when sending. A retry of the same selection reuses its original receipt.
	private send(change: TicketChange): Promise<unknown> {
		if (change.operation === 'registration_cancel') {
			const recovering = !!this.cancellationId;
			this.cancellationId ??= crypto.randomUUID();
			return this.viewService.undoRegistration(this.cancellationId, recovering);
		}
		const { slot } = change;
		if (!this.appointmentIntent || !sameAppointment(this.appointmentIntent.slot, slot)) {
			this.appointmentIntent = {
				mutationId: crypto.randomUUID(),
				slot: { ...slot, dateTime: new Date(slot.dateTime) },
			};
		}
		return this.viewService.changeRegistrationDateTime(this.appointmentIntent.slot, this.appointmentIntent.mutationId);
	}

	private async showSuccess(change: TicketChange): Promise<void> {
		if (change.operation === 'registration_cancel') {
			this.cancellationId = undefined;
			this.analytics.logEvent('cancel_registration');
			await this.router.navigate(['/pre-registration/overview']);
		} else {
			this.appointmentIntent = undefined;
			this.analytics.logEvent('change_registration_datetime');
			await this.dialogs.notify('COMMON.SUCCESS', 'CONFIRMATION.REGISTRATION_UPDATED_MSG');
		}
	}
}
