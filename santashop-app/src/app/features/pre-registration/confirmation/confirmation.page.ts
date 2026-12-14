import {
	ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, viewChild, signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AnalyticsWrapper, trackAnalyticsOperation, ErrorHandlerService, AppStateService, TimeSlotPipe } from '@santashop/core';
import {
	LoadingController, ModalController, IonContent, IonGrid, IonRow, IonCol, IonCard, IonText, IonButton, IonItem,
} from '@ionic/angular/standalone';
import { CustomerDialogs } from '../../../shared/customer-dialogs';
import { requiresAppointmentReview, sameAppointment } from '../appointment-availability';
import { IError, DateTimeSlot } from '@santashop/models';
import { TranslateService, TranslateModule } from '@ngx-translate/core';
import { PreRegistrationService } from '../../../core';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { RegistrationChildrenComponent } from '../registration-children.component';
import { ChangeDatetimeModalComponent } from './change-datetime-modal/change-datetime-modal.component';
import { DateTimeSlotsService } from './date-time-slots.service';
import { firstValueFrom } from 'rxjs';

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
	private readonly loadingController = inject(LoadingController);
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
		await this.withCurrentAccount(async (uid) => {
			const confirmed = await this.dialogs.confirm({
				header: 'CONFIRMATION.ARE_YOU_SURE', message: 'CONFIRMATION.CONFIRM_CANCELLATION_MSG',
				cancel: 'COMMON.GO_BACK', confirm: 'COMMON.CONFIRM', emphasize: 'cancel',
			});
			if (!confirmed || !this.isCurrentIdentity(uid)) return;

			const recovering = !!this.cancellationId;
			const mutationId = (this.cancellationId ??= crypto.randomUUID());
			await this.save(uid, 'registration_cancel',
				() => this.viewService.undoRegistration(mutationId, recovering),
				async () => {
					this.cancellationId = undefined;
					this.analytics.logEvent('cancel_registration');
					await this.router.navigate(['/pre-registration/overview']);
				},
			);
		});
	}

	public async changeRegistration(): Promise<void> {
		await this.withCurrentAccount(async (uid) => {
			if (await firstValueFrom(this.viewService.hasCheckedIn$)) {
				await this.dialogs.notify('COMMON.ERROR', 'CONFIRMATION.CANNOT_CHANGE_AFTER_CHECKIN');
				return;
			}
			const currentSlot = await firstValueFrom(this.viewService.dateTimeSlot$);
			if (!currentSlot) {
				await this.errorHandler.handleError({ message: 'Unable to load registration information' } as IError);
				return;
			}

			const modal = await this.modalController.create({
				component: ChangeDatetimeModalComponent,
				componentProps: { currentSlot, availableSlots: this.dateTimeService.availableSlots$ },
			});
			await modal.present();
			const { data, role } = await modal.onDidDismiss<DateTimeSlot>();
			if (role !== 'confirm' || !data || !this.isCurrentIdentity(uid)) return;

			// A retry of the same selection must reuse the original idempotency key.
			if (!this.appointmentIntent || !sameAppointment(this.appointmentIntent.slot, data)) {
				this.appointmentIntent = {
					mutationId: crypto.randomUUID(),
					slot: { ...data, dateTime: new Date(data.dateTime) },
				};
			}
			const { slot, mutationId } = this.appointmentIntent;
			await this.save(uid, 'appointment_change',
				() => this.viewService.changeRegistrationDateTime(slot, mutationId),
				async () => {
					this.appointmentIntent = undefined;
					this.analytics.logEvent('change_registration_datetime');
					await this.dialogs.notify('COMMON.SUCCESS', 'CONFIRMATION.REGISTRATION_UPDATED_MSG');
				},
			);
		});
	}

	private async withCurrentAccount(action: (uid: string | undefined) => Promise<void>): Promise<void> {
		if (this.mutationPending()) return;
		this.mutationPending.set(true);
		try {
			const uid = this.viewService.currentIdentityKey;
			if (uid !== this.intentUid) {
				this.intentUid = uid;
				this.cancellationId = undefined;
				this.appointmentIntent = undefined;
			}
			await action(uid);
		} finally {
			this.mutationPending.set(false);
		}
	}

	private async save(
		uid: string | undefined,
		operation: 'registration_cancel' | 'appointment_change',
		mutate: () => Promise<unknown>,
		onSuccess: () => Promise<void>,
	): Promise<void> {
		const changing = operation === 'appointment_change';
		const loader = await this.loadingController.create({
			message: this.translateService.instant(changing
				? 'CONFIRMATION.UPDATING_REGISTRATION' : 'CONFIRMATION.CANCELLING_REGISTRATION'),
		});
		await loader.present();
		try {
			if (!this.isCurrentIdentity(uid)) return;
			await trackAnalyticsOperation(this.analytics, operation, mutate);
			if (this.isCurrentIdentity(uid)) await onSuccess();
		} catch (error) {
			const problem = changing && requiresAppointmentReview(error)
				? { message: this.translateService.instant('OVERVIEW.APPOINTMENT_REVIEW_REQUIRED') }
				: error;
			await this.errorHandler.handleError(problem as IError);
		} finally {
			await loader.dismiss().catch(() => false);
		}
	}

	private isCurrentIdentity(identity: string | undefined): boolean {
		return (
			!this.destroyRef.destroyed &&
			identity === this.viewService.currentIdentityKey
		);
	}
}
