import { ModalController } from '@santashop/core/ui';
import { Injectable, DestroyRef, computed, inject, signal, type Signal } from '@angular/core';
import { ticketImage } from '../../../core/services/ticket-image';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { Router } from '@angular/router';
import { AppointmentSlots, AnalyticsWrapper, trackAnalyticsOperation, ErrorHandlerService, AppStateService } from '@santashop/core';
import { CustomerDialogs } from '../../../shared/customer-dialogs';
import { IError, DateTimeSlot, sameAppointment, requiresAppointmentReview } from '@santashop/models';
import { TranslateService } from '@ngx-translate/core';
import { RegistrationDetails, PreRegistrationService } from '../../../core';
import { ChangeDatetimeModalComponent } from './change-datetime-modal/change-datetime-modal.component';

type TicketChange =
	| { operation: 'registration_cancel' }
	| { operation: 'appointment_change'; slot: DateTimeSlot };

@Injectable()
export class RegistrationTicket {
	public readonly mutationPending = signal(false);
	private intentUid?: string;
	private cancellationId?: string;
	private appointmentIntent?: { mutationId: string; slot: DateTimeSlot };

	private readonly viewService = inject(PreRegistrationService);
	private readonly destroyRef = inject(DestroyRef);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly modalController = inject(ModalController);
	private readonly router = inject(Router);
	private readonly errorHandler = inject(ErrorHandlerService);
	private readonly translateService = inject(TranslateService);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly appStateService = inject(AppStateService);
	private readonly dateTimeService = inject(AppointmentSlots);

	public readonly details = new RegistrationDetails();
	public readonly qrCode = ticketImage(this.details.record);
	public readonly allowChangeRegistration = computed(() => this.appStateService.allowChangeRegistration() && this.details.checkedIn() === false);
	public readonly allowCancelRegistration = computed(() => this.appStateService.allowCancelRegistration() && this.details.checkedIn() === false);

	private readonly addressKeys = ['EVENT_INFO.EVENT_ADDRESS1', 'EVENT_INFO.EVENT_ADDRESS2'];
	public readonly encodedEventAddress = toSignal(this.translateService.stream(this.addressKeys).pipe(
		map((text) => encodeURIComponent(this.addressKeys.map((key) => text[key]).join(', '))),
	), { initialValue: '' });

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
		if (this.details.checkedIn()) {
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
		const current = this.details.slot();
		if (!current?.dateTime) {
			await this.errorHandler.handleError({ message: 'Unable to load registration information' } as IError);
			return;
		}

		const uid = this.viewService.currentIdentityKey;
		const sameAccount = (): boolean => !this.destroyRef.destroyed && uid === this.viewService.currentIdentityKey;
		const canSave = (): boolean => {
			const latest = this.details.slot();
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
