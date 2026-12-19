import { ToastController } from '@santashop/core/ui';
import { Injectable, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
	type AuthSession, type ChildSaveRequest,
	AnalyticsWrapper, trackAnalyticsOperation, AuthService, createMutationId, FireRepoLite, PROGRAM_YEAR, readAppointmentSlots, validateChild,
} from '@santashop/core';
import { type Auth, Child, DateTimeSlot, requiresAppointmentReview, reviewedAppointment } from '@santashop/models';
import { filter, firstValueFrom, timeout } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { RegistrationDetails, PreRegistrationService } from '../../../core';
import { EmailChangeRecoveryService } from '../../../core/services/email-change-recovery.service';
import { refreshAppointments } from '../appointment-refresh';
import { CustomerDialogs } from '../../../shared/customer-dialogs';

const savedMessages = {
	child_save: 'OVERVIEW.CHILD_SAVED',
	child_remove: 'OVERVIEW.CHILD_REMOVED',
	appointment_select: 'OVERVIEW.APPOINTMENT_SAVED',
	email_update: 'OVERVIEW.EMAIL_UPDATED',
	registration_submit: 'OVERVIEW.REGISTRATION_SUBMITTED',
	registration_review: undefined,
};

@Injectable()
export class RegistrationWorkspace {
	private readonly destroyRef = inject(DestroyRef);
	private readonly registration = inject(PreRegistrationService);
	private readonly authService = inject(AuthService);
	private readonly emailRecovery = inject(EmailChangeRecoveryService);
	private readonly fireRepo = inject(FireRepoLite);
	private readonly router = inject(Router);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly toastController = inject(ToastController);
	private readonly translateService = inject(TranslateService);

	public readonly programYear = inject(PROGRAM_YEAR);
	public readonly details = new RegistrationDetails();
	public readonly emailAddress = computed(() => this.details.record()?.emailAddress ?? '');
	public readonly scheduleExpanded = signal(false);
	public readonly reviewExpanded = signal(false);
	public readonly isSaving = signal(false);
	public readonly reviewing = signal(false);
	private readonly slotRefresh = signal(0);
	private pendingCompletion?: { identity: AuthSession | undefined; mutationId: string };
	private reviewVersion = 0;

	constructor() {
		effect(() => {
			if (this.details.submitted()) void this.showConfirmation();
		});
	}

	private readonly schedule = rxResource({
		params: this.slotRefresh,
		stream: () => readAppointmentSlots(this.fireRepo, this.programYear, 'all').pipe(
			refreshAppointments(this.registration.hasCheckedIn$),
		),
	});
	public readonly scheduleError = computed(() => !!this.schedule.error());
	public readonly availableSlots = computed(() => this.schedule.hasValue() ? this.schedule.value() : undefined);

	public refreshRegistration(): void {
		this.registration.refresh();
	}

	public retrySchedule(): void {
		this.slotRefresh.update(version => version + 1);
	}

	public async saveChild({ child, isNew }: ChildSaveRequest): Promise<'another' | 'close' | undefined> {
		const identity = this.registration.identity();
		const scheduleLocked = !this.details.canSchedule();
		const saved = await this.runWorkspaceAction('child_save', () => {
			const validated = validateChild({ programYearAdded: this.programYear, ...child }, this.programYear);
			delete validated.error;
			return this.registration.saveDraftChild({ child: validated, mutationId: createMutationId() });
		});
		if (!saved) return;
		if (scheduleLocked) this.retrySchedule();
		this.analytics.logEventWithParams('workspace_child_saved', { action: isNew ? 'added' : 'edited' });
		const another = isNew && await this.dialogs.confirm({
			header: 'OVERVIEW.ANOTHER_CHILD_TITLE', message: 'OVERVIEW.ANOTHER_CHILD_MESSAGE',
			cancel: 'COMMON.NO', confirm: 'COMMON.YES', backdropDismiss: false,
		});
		if (!this.isCurrent(identity)) return;
		return another ? 'another' : 'close';
	}

	public async deleteChild({ id: childId }: Child): Promise<boolean> {
		if (childId === undefined) {
			await this.warn('OVERVIEW.CHILD_REMOVE_FAILED');
			return false;
		}
		const deleted = await this.runWorkspaceAction('child_remove', () =>
			this.registration.deleteDraftChild({ childId, mutationId: createMutationId() }),
		);
		if (deleted) this.analytics.logEvent('workspace_child_removed');
		return deleted;
	}

	public async chooseDateTime(slot?: DateTimeSlot): Promise<void> {
		if (!slot) return;
		if (!slot.enabled || !slot.id) return this.warn('OVERVIEW.APPOINTMENT_UNAVAILABLE');
		if (!await this.saveAppointment('appointment_select', slot)) return;
		this.reviewing.set(false);
		this.analytics.logEvent('workspace_appointment_saved');
	}

	private saveAppointment(operation: 'appointment_select' | 'registration_review', slot: DateTimeSlot): Promise<boolean> {
		return this.runWorkspaceAction(operation, () =>
			this.registration.setDraftAppointment(reviewedAppointment(slot, createMutationId())),
		);
	}

	public async submitRegistration(): Promise<void> {
		if (!this.details.canSubmit()) return;
		await this.runWorkspaceAction('registration_submit', async () => {
			this.retrySchedule();
			const identity = this.registration.identity();
			if (!this.pendingCompletion || this.pendingCompletion.identity !== identity) {
				this.pendingCompletion = { identity, mutationId: createMutationId() };
			}
			const result = await this.registration.completeRegistration({ mutationId: this.pendingCompletion.mutationId });
			if (!result.data) throw new Error(this.translateService.instant('OVERVIEW.SUBMIT_FAILED'));
		});
	}

	// Either the refreshed record or the callable response may arrive first. Consume the intent once.
	private async showConfirmation(): Promise<void> {
		if (!this.pendingCompletion || !this.isCurrent(this.pendingCompletion.identity)) return;
		this.pendingCompletion = undefined;
		await this.router.navigate(['/pre-registration/confirmation']);
	}

	public async updateEmailAddress({ password, emailAddress }: Auth): Promise<boolean> {
		const updated = await this.runWorkspaceAction('email_update', () =>
			this.authService.changeEmailAddress(password, emailAddress),
		);
		if (updated) {
			this.refreshRegistration();
			this.analytics.logEvent('workspace_email_updated');
		}
		return updated;
	}

	public async startReview(): Promise<void> {
		const slot = this.details.slot();
		if (!this.details.canSubmit() || !slot?.id || this.isSaving()) return;
		this.reviewExpanded.set(true);
		this.retrySchedule();
		const version = this.reviewVersion;
		const reviewed = await this.saveAppointment('registration_review', slot);
		if (!reviewed || version !== this.reviewVersion) return;
		this.scheduleExpanded.set(false);
		this.reviewing.set(true);
		this.analytics.logEvent('workspace_review_started');
	}

	private leaveReview(): void {
		this.reviewVersion++;
		this.reviewing.set(false);
		this.reviewExpanded.set(false);
	}

	public resumeReview(): void {
		if (this.details.submitted()) return;
		if (this.reviewing()) this.analytics.logEvent('workspace_review_resumed');
		this.leaveReview();
	}

	public makeChanges(): void {
		this.leaveReview();
		this.analytics.logEvent('workspace_review_changes');
	}

	public reviewAndSubmit(): void {
		if (!this.details.canSubmit() || this.isSaving()) return;
		this.analytics.logEvent('workspace_completion_nudge_clicked');
		void this.startReview();
	}

	private isCurrent(identity: AuthSession | undefined): boolean {
		return !this.destroyRef.destroyed && this.registration.identity() === identity;
	}

	private async runWorkspaceAction(
		operation: keyof typeof savedMessages,
		request: () => Promise<unknown>,
	): Promise<boolean> {
		if (this.isSaving()) return false;
		const identity = this.registration.identity();
		const key = savedMessages[operation];
		const message = key && this.translateService.instant(key);
		this.isSaving.set(true);
		try {
			await trackAnalyticsOperation(this.analytics, operation, request);
			if (!this.isCurrent(identity)) return false;
			if (operation === 'registration_submit') {
				this.analytics.logEvent('submit_registration');
				if (this.pendingCompletion) {
					await firstValueFrom(this.registration.registrationComplete$.pipe(
						filter((ready) => ready || !this.isCurrent(identity)), timeout(15000), takeUntilDestroyed(this.destroyRef),
					));
					await this.showConfirmation();
				}
			}
			if (message && this.isCurrent(identity)) await this.presentWorkspaceToast(message, 'success');
			return this.isCurrent(identity);
		} catch (error) {
			// Email recovery may reauthenticate the same shopper. Its service verifies the recovered account.
			if (operation === 'email_update' && await this.emailRecovery.recover(error)) {
				await this.presentWorkspaceToast((error as Error).message, 'danger');
			} else if (this.isCurrent(identity)) {
				await this.reportFailure(operation, error);
			}
			return false;
		} finally {
			this.isSaving.set(false);
		}
	}

	private async reportFailure(operation: keyof typeof savedMessages, error: unknown): Promise<void> {
		if (requiresAppointmentReview(error)) {
			this.analytics.logEvent('workspace_appointment_review_required');
			this.pendingCompletion = undefined;
			this.leaveReview();
			this.scheduleExpanded.set(this.details.canSchedule());
			this.retrySchedule();
			return this.warn('OVERVIEW.APPOINTMENT_REVIEW_REQUIRED');
		}
		if (operation === 'registration_review') {
			this.leaveReview();
			return this.warn('OVERVIEW.SAVE_FAILED');
		}
		if (this.details.submitted()) {
			if (operation === 'registration_submit') return this.showConfirmation();
			await this.router.navigate(['/pre-registration/confirmation']);
			return;
		}
		if (error instanceof Error) return this.presentWorkspaceToast(error.message, 'danger');
		return this.warn('OVERVIEW.SAVE_FAILED');
	}

	private warn(key: string): Promise<void> {
		return this.presentWorkspaceToast(this.translateService.instant(key), 'danger');
	}

	private async presentWorkspaceToast(
		message: string,
		color: 'success' | 'danger',
	): Promise<void> {
		await this.toastController.dismiss('workspace-toast');
		const toast = await this.toastController.create({
			id: 'workspace-toast',
			message,
			color,
			duration: color === 'success' ? 4000 : 6500,
		});
		await toast.present();
	}
}
