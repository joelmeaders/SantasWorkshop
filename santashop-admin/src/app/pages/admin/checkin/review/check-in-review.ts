import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { presentAdminAlert } from '../../../../shared/preferences/admin-overlays';

import { Injectable, inject, OnDestroy } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
	requiresAppointmentReview, reviewedAppointment,
	type Child, type DateTimeSlot, type Registration, type ResolveRegistrationScanResult,
} from '@santashop/models';
import { distinctUntilChanged, map, catchError, EMPTY, from, switchMap } from 'rxjs';
import { AppointmentSlots, StaffAccess, AppStateService, createMutationId, FunctionsWrapper } from '@santashop/core/admin/firestore';
import { StaffSession, isBlockedScan } from '../../../../shared/services/staff-session';
import { CheckInService } from '../../../../shared/services/check-in.service';
import { LookupService } from '../../../../shared/services/lookup.service';
import { DateTimeModalComponent } from '../../../../shared/components/date-time-modal/date-time-modal.component';
import { FamilyEditor } from '../../family-editor';

@Injectable()
export class CheckInReview extends FamilyEditor implements OnDestroy {
	public readonly isAdmin = inject(StaffAccess).isAdmin;
	public readonly language = inject(AdminLanguageService);
	private readonly checkinContext = inject(StaffSession);
	private readonly lookupService = inject(LookupService);
	private readonly checkinService = inject(CheckInService);
	private readonly appStateService = inject(AppStateService);
	private readonly dateTimeModalService = inject(AppointmentSlots);
	private readonly functions = inject(FunctionsWrapper);

	private readonly router = inject(Router);
	private readonly route = inject(ActivatedRoute);

	public readonly checkinEnabled = this.appStateService.checkinEnabled;
	public readonly allowCancelRegistration = this.appStateService.allowCancelRegistration;
	public readonly registration = this.checkinContext.registration;
	private readonly inputMethod = this.checkinContext.inputMethod;
	public wasEdited = false;

	// A direct link may change codes while this route remains mounted.
	private readonly lookup = this.route.params.pipe(
		map(params => params['qrcode'] as string | undefined),
		distinctUntilChanged(),
		switchMap(code => {
			if (!code) return EMPTY;
			this.clearFamily();
			this.wasEdited = false;
			this.checkinContext.resetRegistration();
			return this.lookupService.getRegistrationByQrCode$(code).pipe(
				catchError(error => from(this.missingRegistrationError(error))),
			);
		}),
	).subscribe(registration => {
		if (registration) this.checkinContext.setRegistration(registration);
	});

	public ngOnDestroy(): void {
		this.lookup.unsubscribe();
		this.clearFamily();
		this.checkinContext.resetRegistration();
	}

	public async cancelReservation(): Promise<void> {
		const registration = this.registration();
		if (this.saving() || !this.isAdmin() || !this.allowCancelRegistration() || !registration?.uid) return;
		const alert = await presentAdminAlert(this.alertController, () => ({
			header: 'Are you sure you want to do this?',
			subHeader: registration.emailAddress,
			message: 'Check that the email address is accurate. Deleting this reservation cannot be undone!',
			buttons: [{ text: 'Ok', role: 'confirm' }, { text: 'Cancel', role: 'cancel' }],
		}));
		if ((await alert.onDidDismiss()).role !== 'confirm') return;
		if (!this.isAdmin() || !this.allowCancelRegistration() || registration !== this.registration()) return;
		await this.saveFamily(async (current) => {
			await this.functions.undoRegistration({ mutationId: createMutationId(), uid: registration.uid });
			if (current() && registration === this.registration()) await this.router.navigate(['admin/landing']);
		});
	}

	private applyEdit(registration: Registration): void {
		this.checkinContext.setRegistration(registration, this.inputMethod());
		this.wasEdited = true;
	}

	public setChildren(children: Child[]): void {
		const registration = this.registration();
		if (registration && !this.saving()) this.applyEdit({ ...registration, children });
	}

	public async editDateTime(): Promise<void> {
		const registration = this.registration();
		if (this.saving() || !this.isAdmin() || !registration?.dateTimeSlot) return;
		const { id, dateTime } = registration.dateTimeSlot;
		const modal = await this.modalController.create({
			component: DateTimeModalComponent,
			componentProps: { currentSlot: { id, dateTime }, availableSlots: this.dateTimeModalService.availableSlots$ },
		});
		await modal.present();
		const { data: slot } = await modal.onDidDismiss<DateTimeSlot | null>();
		if (slot === undefined || !this.isAdmin() || registration !== this.registration()) return;
		if (slot === null) {
			const updated = { ...registration };
			delete updated.dateTimeSlot;
			this.applyEdit(updated);
			return;
		}
		await this.saveFamily(async (current) => {
			try {
				await this.functions.changeRegistrationDateTime({
					...reviewedAppointment(slot, createMutationId()), registrationUid: registration.uid,
				});
				if (current() && this.registration() === registration) {
					this.applyEdit({ ...registration, dateTimeSlot: { id: slot.id, dateTime: slot.dateTime } });
				}
			} catch (error) {
				if (current() && this.registration() === registration) await presentAdminAlert(this.alertController, () => ({
					header: 'Error changing date/time', buttons: ['OK'],
					message: requiresAppointmentReview(error)
						? 'That appointment is no longer available. Please choose another time.'
						: (error as Error)?.message ?? String(error),
				}));
			}
		});
	}

	public checkIn(): Promise<void> {
		const registration = this.registration();
		if (!registration || !this.checkinEnabled()) return Promise.resolve();
		return this.saveFamily(async (current) => {
			const active = (): boolean => current() && this.registration() === registration;
			try {
				const result = await this.checkinService.checkIn(registration, this.wasEdited, this.inputMethod());
				if (!active()) return;
				this.checkinContext.setCheckIn(result, registration.qrcode ?? 'nocode');
				await this.router.navigate(['/admin/checkin/confirmation']);
			} catch (error) {
				if (!active()) return;
				const err = error as { details?: ResolveRegistrationScanResult; message?: string };
				if (isBlockedScan(err?.details)) {
					this.checkinContext.setBlockedScan(err.details, registration.qrcode);
					await this.router.navigate(['/admin/checkin/duplicate', registration.uid]);
					return;
				}
				const alert = await presentAdminAlert(this.alertController, () => ({
					header: 'Error checking in',
					subHeader: this.language.text('code: {{v0}}', { v0: registration.qrcode }),
					message: err?.message ?? String(error), buttons: ['OK'],
				}));
				await alert.onDidDismiss();
				if (!active()) return;
				this.checkinContext.reset();
				await this.router.navigate(['/admin/checkin/scan']);
			}
		});
	}

	private async missingRegistrationError(error: unknown): Promise<undefined> {
		const current = this.currentFamily();
		const err = error as { message?: string };
		const alert = await presentAdminAlert(this.alertController, () => ({
			header: 'Error',
			message: err.message ?? String(error),
			buttons: [{ text: 'OK' }, { text: 'Try Search', role: 'search' }],
		}));
		const { role } = await alert.onDidDismiss();

		if (current() && !this.registration() && role === 'search') await this.router.navigate(['admin/search']);
		return undefined;
	}
}
