import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
	IonContent, IonListHeader, IonNote, IonItemDivider,
	IonLabel, IonItem, IonText, IonIcon, IonButton,
} from '@ionic/angular/standalone';
import {
	requiresAppointmentReview, reviewedAppointment,
	type Child, type DateTimeSlot, type Registration, type ResolveRegistrationScanResult,
} from '@santashop/models';
import { catchError, EMPTY, from, Subject, switchMap } from 'rxjs';
import { AppStateService, AuthService, createMutationId, FunctionsWrapper } from '@santashop/core/admin/firestore';
import { CheckInContextService, isBlockedScan } from '../../../../shared/services/check-in-context.service';
import { CheckInService } from '../../../../shared/services/check-in.service';
import { LookupService } from '../../../../shared/services/lookup.service';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { ManageChildrenComponent } from '../../../../shared/components/manage-children/manage-children.component';
import { DateTimeModalComponent } from '../../../../shared/components/date-time-modal/date-time-modal.component';
import { DateTimeModalService } from '../../../../shared/components/date-time-modal/date-time-modal.service';
import { FamilyEditor } from '../../family-editor';
import { addIcons } from 'ionicons';
import { checkmarkCircle } from 'ionicons/icons';

@Component({
	selector: 'admin-review',
	templateUrl: './review.page.html',
	styleUrls: ['./review.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, ManageChildrenComponent, RouterLink, AdminDatePipe, IonContent,
		IonListHeader, IonNote, IonItemDivider, IonLabel, IonItem, IonText, IonIcon, IonButton,
	],
})
export class ReviewPage extends FamilyEditor {
	public readonly isAdmin = toSignal(inject(AuthService).isAdmin$, {
		initialValue: false,
	});
	public readonly language = inject(AdminLanguageService);
	private readonly checkinContext = inject(CheckInContextService);
	private readonly lookupService = inject(LookupService);
	private readonly checkinService = inject(CheckInService);
	private readonly appStateService = inject(AppStateService);
	private readonly dateTimeModalService = inject(DateTimeModalService);
	private readonly functions = inject(FunctionsWrapper);

	private readonly router = inject(Router);
	private readonly route = inject(ActivatedRoute);

	public readonly checkinEnabled = toSignal(this.appStateService.checkinEnabled$);
	public readonly allowCancelRegistration = toSignal(this.appStateService.allowCancelRegistration$);
	public readonly registration = toSignal(this.checkinContext.currentRegistration$);
	private readonly inputMethod = toSignal(this.checkinContext.inputMethod$, { requireSync: true });
	private readonly lookupCode = new Subject<string | undefined>();
	public wasEdited = false;

	constructor() {
		super();
		addIcons({ checkmarkCircle });
		this.lookupCode.pipe(
			switchMap((code) => code ? this.lookupService.getRegistrationByQrCode$(code).pipe(
				catchError((error) => from(this.missingRegistrationError(error))),
			) : EMPTY),
			takeUntilDestroyed(),
		).subscribe((registration) => {
			if (registration) this.checkinContext.setRegistration(registration);
		});
	}

	public ionViewDidEnter(): void {
		this.wasEdited = false;
		const code = this.route.snapshot?.params?.['qrcode'];
		if (code) this.lookupCode.next(code);
	}

	public ionViewWillLeave(): void {
		this.clearFamily();
		this.lookupCode.next(undefined);
		this.checkinContext.resetRegistration();
		this.wasEdited = false;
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

	protected updateChildren(change: (children: Child[]) => Child[]): void {
		const registration = this.registration();
		if (registration) this.applyEdit({ ...registration, children: change(registration.children ?? []) });
	}

	public async editDateTime(): Promise<void> {
		const registration = this.registration();
		if (this.saving() || !this.isAdmin() || !registration?.dateTimeSlot) return;
		const { id, dateTime } = registration.dateTimeSlot;
		const modal = await this.modalController.create({
			component: DateTimeModalComponent,
			componentProps: { currentSlot: { id, dateTime }, slots$: this.dateTimeModalService.availableSlots$ },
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
