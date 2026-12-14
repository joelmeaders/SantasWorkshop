import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { EmailChangeRecoveryService } from '../../../core/services/email-change-recovery.service';
import { Router } from '@angular/router';
import {
	ErrorHandlerService, AuthService, FireRepoLite, AnalyticsWrapper, trackAnalyticsOperation, FunctionsWrapper,
} from '@santashop/core';
import { LoadingController } from '@ionic/angular/standalone';
import { COLLECTION_SCHEMA, User, ChangeUserInfo, IError } from '@santashop/models';
import {
	BehaviorSubject, combineLatest, Subject, of, defer, catchError, startWith, map, shareReplay, switchMap, takeUntil,
} from 'rxjs';
import { CustomerDialogs } from '../../../shared/customer-dialogs';
import { newChangeInfoForm } from './change-info/change-info.form';
import { changeEmailForm, changePasswordForm } from './profile.form';

@Injectable({
	providedIn: 'root',
})
export class ProfilePageService implements OnDestroy {
	private readonly httpService = inject(FireRepoLite);
	private readonly authService = inject(AuthService);
	private readonly emailRecovery = inject(EmailChangeRecoveryService);
	private readonly functions = inject(FunctionsWrapper);
	private readonly errorHandler = inject(ErrorHandlerService);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly loadingController = inject(LoadingController);
	private readonly router = inject(Router);
	private readonly analytics = inject(AnalyticsWrapper);

	private readonly destroy$ = new Subject<void>();
	private profileUid: string | undefined;
	private profileVersion = 0;
	private readonly profileUpdates$ = new BehaviorSubject<Partial<User>>({});

	public readonly profileForm = newChangeInfoForm();

	public readonly changeEmailForm = changeEmailForm();
	public readonly recoveringEmail = signal(false);

	public readonly changePasswordForm = changePasswordForm();

	public readonly userProfile$ = this.authService.currentUser$.pipe(
		switchMap((user) => {
			if (this.profileUid !== user?.uid) {
				this.profileUid = user?.uid;
				this.profileVersion++;
				this.profileUpdates$.next({});
				this.profileForm.reset();
				this.changeEmailForm.reset();
				this.recoveringEmail.set(false);
				this.changePasswordForm.reset();
			}
			const recovery = this.authService.emailChangeRecovery;
			if (recovery && recovery.uid === user?.uid) {
				this.changeEmailForm.reset({
					emailAddress: recovery.emailAddress,
				});
				this.recoveringEmail.set(true);
			}
			if (!user) return of(undefined);
			const record$ = defer(() => this.httpService.collection<User>(COLLECTION_SCHEMA.users).read(user.uid));
			return combineLatest([record$, this.profileUpdates$]).pipe(
				map(([record, updates]) => record ? { ...record, ...updates } : undefined),
				catchError(() => of(undefined)),
				startWith(undefined),
			);
		}),
		takeUntil(this.destroy$),
		shareReplay(1),
	);

	public readonly setUserFormSubscription = this.userProfile$.subscribe((user) => {
		if (!user) {
			this.profileForm.reset();
			return;
		}
		const { firstName, lastName, zipCode } = user;
		this.profileForm.patchValue({ firstName, lastName, zipCode });
	});

	public ngOnDestroy(): void {
		this.destroy$.next();
		this.destroy$.complete();
	}

	public async updatePublicProfile(): Promise<void> {
		const newInfo = this.profileForm.value as ChangeUserInfo;
		const version = this.profileVersion;

		const loader = await this.loadingController.create({ message: 'Updating account...' });
		await loader.present();
		try {
			await trackAnalyticsOperation(this.analytics, 'profile_update', () =>
				this.functions.changeAccountInformation(newInfo),
			);
			this.analytics.logEvent('profile_update_info');
			await this.authService.refreshCurrentUser();
			if (version !== this.profileVersion) return;
			this.profileUpdates$.next({
				...this.profileUpdates$.value,
				...newInfo,
				zipCode: newInfo.zipCode,
			});
			this.router.navigate(['/pre-registration/profile']);
		} catch (error) {
			await this.errorHandler.handleError(error as IError);
		} finally {
			await loader.dismiss().catch(() => false);
		}
	}

	public async changeEmailAddress(): Promise<void> {
		if (this.changeEmailForm.invalid) {
			this.changeEmailForm.markAllAsTouched();
			return;
		}
		const { password, emailAddress } = this.changeEmailForm.value;
		try {
			await trackAnalyticsOperation(this.analytics, 'email_update', () =>
				this.authService.changeEmailAddress(password!, emailAddress!),
			);
			this.analytics.logEvent('profile_update_email');
			this.recoveringEmail.set(false);
			await this.emailChangedAlert();
			this.changeEmailForm.reset();
			await this.router.navigate(['/pre-registration/profile']);
		} catch (error) {
			await this.emailRecovery.recover(error);
			await this.errorHandler.handleError(error as IError);
		}
	}

	public async changePassword(): Promise<void> {
		if (this.changePasswordForm.invalid) {
			this.changePasswordForm.markAllAsTouched();
			return;
		}
		const { oldPassword, newPassword } = this.changePasswordForm.value;
		try {
			await trackAnalyticsOperation(this.analytics, 'password_update', () =>
				this.authService.changePassword(oldPassword!, newPassword!),
			);
			this.analytics.logEvent('profile_update_password');
			this.changePasswordForm.reset();
			await this.passwordChangedAlert();
		} catch (error) {
			await this.errorHandler.handleError(error as IError);
		}
		void this.router.navigate(['/pre-registration/profile']);
	}

	public async emailChangedAlert(): ReturnType<HTMLIonAlertElement['onDidDismiss']> {
		const alert = await this.dialogs.notify('PROFILE.DONE', 'PROFILE.EMAIL_UPDATED', 'Ok');
		return alert.onDidDismiss();
	}

	public async passwordChangedAlert(): ReturnType<HTMLIonAlertElement['onDidDismiss']> {
		const alert = await this.dialogs.notify('PROFILE.PASSWORD_CHANGED', 'PROFILE.PASSWORD_CHANGED_TEXT', 'Ok');
		return alert.onDidDismiss();
	}
}
