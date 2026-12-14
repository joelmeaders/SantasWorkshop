import {
	AfterViewInit, ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal, viewChild,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
	AnalyticsWrapper, trackAnalyticsOperation, AuthService, createMutationId, FireRepoLite, PROGRAM_YEAR, watchAppointmentSlots, validateChild,
} from '@santashop/core';
import { Child, DateTimeSlot } from '@santashop/models';
import { BehaviorSubject, catchError, filter, firstValueFrom, of, switchMap, tap, timeout } from 'rxjs';
import { IonCol, IonButton, IonContent, IonGrid, IonIcon, IonRow, ToastController } from '@ionic/angular/standalone';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { alertCircleOutline } from 'ionicons/icons';
import { PreRegistrationService } from '../../../core';
import { EmailChangeRecoveryService } from '../../../core/services/email-change-recovery.service';
import { CustomerDialogs } from '../../../shared/customer-dialogs';
import { requiresAppointmentReview } from '../appointment-availability';
import { ChildSaveRequest, ChildrenCardComponent } from './children-card/children-card.component';
import { ScheduleCardComponent } from './schedule-card/schedule-card.component';
import { WaitingListComponent } from '../../waiting-list/waiting-list.component';
import { EmailUpdateRequest, SubmitCardComponent } from './submit-card/submit-card.component';

const savedMessages = {
	child_save: 'OVERVIEW.CHILD_SAVED',
	child_remove: 'OVERVIEW.CHILD_REMOVED',
	appointment_select: 'OVERVIEW.APPOINTMENT_SAVED',
	email_update: 'OVERVIEW.EMAIL_UPDATED',
	registration_submit: 'OVERVIEW.REGISTRATION_SUBMITTED',
	registration_review: undefined,
};

@Component({
	host: {
		'(window:hashchange)': 'focusHashSection()',
		'(document:visibilitychange)': 'resumeReview()',
		'(window:online)': 'resumeReview()',
	},
	selector: 'app-overview',
	templateUrl: './overview.page.html',
	styleUrls: ['./overview.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		WaitingListComponent, ChildrenCardComponent, ScheduleCardComponent, SubmitCardComponent,
		IonContent, IonGrid, IonRow, IonCol, IonButton, IonIcon, TranslateModule,
	],
})
export class OverviewPage implements AfterViewInit {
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
	private readonly platformId = inject(PLATFORM_ID);
	private readonly childrenCard = viewChild(ChildrenCardComponent);
	private readonly scheduleCard = viewChild(ScheduleCardComponent);
	private readonly submitCard = viewChild(SubmitCardComponent);

	public readonly programYear = inject(PROGRAM_YEAR);
	public readonly userRegistration = toSignal(this.registration.userRegistration$);
	public readonly children = toSignal(this.registration.children$, { initialValue: [] });
	public readonly childCount = toSignal(this.registration.childCount$, { initialValue: 0 });
	public readonly dateTimeSlot = toSignal(this.registration.dateTimeSlot$);
	public readonly registrationSubmitted = toSignal(this.registration.registrationSubmitted$, { initialValue: false });
	private readonly noErrorsInChildren = toSignal(this.registration.noErrorsInChildren$, { initialValue: false });
	public readonly emailAddress = computed(() => this.userRegistration()?.emailAddress ?? '');
	public readonly isSaving = signal(false);
	public readonly reviewing = signal(false);
	private readonly slotRefresh = new BehaviorSubject<void>(undefined);
	private pendingCompletion?: { identity: string | undefined; mutationId: string };
	private reviewVersion = 0;

	constructor() {
		addIcons({ alertCircleOutline });
		effect(() => {
			if (this.registrationSubmitted()) void this.showConfirmation();
		});
	}

	public readonly canChooseDateTime = computed(() => this.childCount() >= 1 && this.noErrorsInChildren());
	public readonly canSubmit = computed(() =>
		this.canChooseDateTime() && !!this.dateTimeSlot() && !this.registrationSubmitted(),
	);

	public readonly scheduleError = signal(false);
	public retrySchedule(): void {
		this.scheduleError.set(false);
		this.slotRefresh.next();
	}

	public readonly availableSlots = toSignal(
		this.slotRefresh.pipe(
			switchMap(() => watchAppointmentSlots(this.fireRepo, this.programYear, 'all').pipe(
				tap(() => this.scheduleError.set(false)),
				catchError(() => {
					this.scheduleError.set(true);
					return of(undefined);
				}),
			)),
		),
	);

	public ngAfterViewInit(): void {
		if (isPlatformBrowser(this.platformId)) this.focusHashSection();
	}

	public ionViewWillEnter(): void {
		this.reviewVersion++;
		this.reviewing.set(false);
	}

	public async saveChild({ child, isNew }: ChildSaveRequest): Promise<void> {
		const identity = this.registration.currentIdentityKey;
		const saved = await this.runWorkspaceAction('child_save', () => {
			const validated = validateChild({ ...child }, this.programYear);
			delete validated.error;
			return this.registration.saveDraftChild({ child: validated, mutationId: createMutationId() });
		});
		if (!saved) return;
		this.analytics.logEventWithParams('workspace_child_saved', { action: isNew ? 'added' : 'edited' });
		const another = isNew && await this.dialogs.confirm({
			header: 'OVERVIEW.ANOTHER_CHILD_TITLE', message: 'OVERVIEW.ANOTHER_CHILD_MESSAGE',
			cancel: 'COMMON.NO', confirm: 'COMMON.YES', backdropDismiss: false,
		});
		if (!this.isCurrent(identity)) return;
		if (another) this.childrenCard()?.openNewChild();
		else this.childrenCard()?.collapseEditor();
	}

	public async deleteChild({ id: childId }: Child): Promise<void> {
		if (childId === undefined) return this.warn('OVERVIEW.CHILD_REMOVE_FAILED');
		const deleted = await this.runWorkspaceAction('child_remove', () =>
			this.registration.deleteDraftChild({ childId, mutationId: createMutationId() }),
		);
		if (!deleted) return;
		this.analytics.logEvent('workspace_child_removed');
		this.childrenCard()?.collapseEditor();
	}

	public async chooseDateTime(slot?: DateTimeSlot): Promise<void> {
		if (!slot) return;
		if (!slot.enabled || !slot.id) return this.warn('OVERVIEW.APPOINTMENT_UNAVAILABLE');
		if (!await this.saveAppointment('appointment_select', slot.id, slot.dateTime)) return;
		this.reviewing.set(false);
		this.analytics.logEvent('workspace_appointment_saved');
	}

	private saveAppointment(
		operation: 'appointment_select' | 'registration_review', slotId: string, date: Date,
	): Promise<boolean> {
		return this.runWorkspaceAction(operation, () => this.registration.setDraftAppointment({
			mutationId: createMutationId(), slotId, reviewedDateTime: date.toISOString(),
		}));
	}

	public async submitRegistration(): Promise<void> {
		await this.runWorkspaceAction('registration_submit', async () => {
			this.slotRefresh.next();
			const identity = this.registration.currentIdentityKey;
			if (!this.pendingCompletion || this.pendingCompletion.identity !== identity) {
				this.pendingCompletion = { identity, mutationId: createMutationId() };
			}
			const result = await this.registration.completeRegistration({ mutationId: this.pendingCompletion.mutationId });
			if (!result.data) throw new Error(this.translateService.instant('OVERVIEW.SUBMIT_FAILED'));
		});
	}

	// Either the live snapshot or the callable response may arrive first. Consume the intent once.
	private async showConfirmation(): Promise<void> {
		if (!this.pendingCompletion || !this.isCurrent(this.pendingCompletion.identity)) return;
		this.pendingCompletion = undefined;
		await this.router.navigate(['/pre-registration/confirmation']);
	}

	public async updateEmailAddress({ password, emailAddress }: EmailUpdateRequest): Promise<void> {
		const updated = await this.runWorkspaceAction('email_update', () =>
			this.authService.changeEmailAddress(password, emailAddress),
		);
		if (!updated) return;
		this.analytics.logEvent('workspace_email_updated');
		this.submitCard()?.completeEmailUpdate();
	}

	public async startReview(): Promise<void> {
		const slot = this.dateTimeSlot();
		if (!slot?.id || this.isSaving()) return;
		this.slotRefresh.next();
		const version = this.reviewVersion;
		const reviewed = await this.saveAppointment('registration_review', slot.id, slot.dateTime);
		if (!reviewed || version !== this.reviewVersion) return;
		this.childrenCard()?.collapseEditor();
		this.scheduleCard()?.collapse();
		this.reviewing.set(true);
		this.analytics.logEvent('workspace_review_started');
	}

	private leaveReview(): void {
		this.reviewVersion++;
		this.reviewing.set(false);
		this.submitCard()?.makeChanges();
	}

	protected resumeReview(): void {
		if (document.visibilityState === 'hidden' || this.registrationSubmitted()) return;
		if (this.reviewing()) this.analytics.logEvent('workspace_review_resumed');
		this.leaveReview();
		this.slotRefresh.next();
	}

	public makeChanges(): void {
		this.reviewVersion++;
		this.analytics.logEvent('workspace_review_changes');
		this.reviewing.set(false);
	}

	public reviewAndSubmit(): void {
		const card = this.submitCard();
		if (!card?.canSubmit()) return;

		this.analytics.logEvent('workspace_completion_nudge_clicked');
		card.open();

		if (!isPlatformBrowser(this.platformId)) return;
		window.setTimeout(() => {
			const reviewSection = document.getElementById('review');
			if (!reviewSection) return;
			const reduceMotion =
				typeof window.matchMedia === 'function' &&
				window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			reviewSection.focus({ preventScroll: true });
			reviewSection.scrollIntoView({
				behavior: reduceMotion ? 'auto' : 'smooth',
				block: 'start',
			});
		});
	}

	protected focusHashSection(): void {
		const hash = window.location.hash.replace('#', '');
		if (!['children', 'appointment', 'review'].includes(hash)) return;
		window.setTimeout(() => document.getElementById(hash)?.focus());
	}

	private isCurrent(identity: string | undefined): boolean {
		return !this.destroyRef.destroyed && this.registration.currentIdentityKey === identity;
	}

	private async runWorkspaceAction(
		operation: keyof typeof savedMessages,
		request: () => Promise<unknown>,
	): Promise<boolean> {
		if (this.isSaving()) return false;
		const identity = this.registration.currentIdentityKey;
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
						filter((ready) => ready || !this.isCurrent(identity)), timeout(15000),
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
			this.scheduleCard()?.open();
			this.slotRefresh.next();
			return this.warn('OVERVIEW.APPOINTMENT_REVIEW_REQUIRED');
		}
		if (operation === 'registration_review') {
			this.leaveReview();
			return this.warn('OVERVIEW.SAVE_FAILED');
		}
		if (this.registrationSubmitted()) {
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
		try {
			await this.toastController.dismiss(undefined, undefined, 'workspace-toast');
		} catch {
			// The previous toast may have already been dismissed by Ionic.
		}
		const toast = await this.toastController.create({
			id: 'workspace-toast',
			message,
			color,
			cssClass: 'workshop-toast',
			duration: color === 'success' ? 4000 : 6500,
			position: 'top',
			swipeGesture: 'vertical',
			htmlAttributes: {
				'aria-live': color === 'success' ? 'polite' : 'assertive',
			},
		});
		await toast.present();
	}
}
