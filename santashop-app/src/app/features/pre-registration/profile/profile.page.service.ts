import { toSignal } from '@angular/core/rxjs-interop';
import { type ShopAlert } from '@santashop/core/ui';
import { computed, untracked, Injectable, OnDestroy, inject, signal } from '@angular/core';
import type { AbstractControl } from '@angular/forms';
import { TranslateService } from '@ngx-translate/core';
import { EmailChangeRecoveryService } from '../../../core/services/email-change-recovery.service';
import { Router } from '@angular/router';
import {
	ErrorHandlerService, AuthService, FireRepoLite, AnalyticsWrapper, trackAnalyticsOperation, FunctionsWrapper, newAuthForm,
} from '@santashop/core';
import { COLLECTION_SCHEMA, User, ChangeUserInfo, IError } from '@santashop/models';
import { of, defer, catchError, startWith, switchMap, tap } from 'rxjs';
import { CustomerDialogs } from '../../../shared/customer-dialogs';
import { newChangeInfoForm } from './change-info/change-info.form';
import { changePasswordForm } from './profile.form';

@Injectable()
export class ProfilePageService implements OnDestroy {
	private readonly httpService = inject(FireRepoLite);
	private readonly authService = inject(AuthService);
	private readonly emailRecovery = inject(EmailChangeRecoveryService);
	private readonly functions = inject(FunctionsWrapper);
	private readonly errorHandler = inject(ErrorHandlerService);
	private readonly dialogs = inject(CustomerDialogs);
	private readonly router = inject(Router);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly translate = inject(TranslateService);
	private profileUid: string | undefined;
	private profileVersion = 0;
	private readonly updates = signal<ChangeUserInfo | undefined>(undefined);

	public readonly saving = signal(false);
	public readonly profileForm = newChangeInfoForm();
	public readonly changeEmailForm = newAuthForm();
	public readonly recoveringEmail = signal(false);
	public readonly changePasswordForm = changePasswordForm();

	public readonly panels = [
		{ key: 'info', title: 'PROFILE.CHANGE_INFO', form: this.profileForm, save: (): Promise<void> => this.updatePublicProfile() },
		{ key: 'email', title: 'PROFILE.CHANGE_EMAIL', form: this.changeEmailForm, save: (): Promise<void> => this.changeEmailAddress() },
		{ key: 'password', title: 'PROFILE.CHANGE_PASSWORD', form: this.changePasswordForm, save: (): Promise<void> => this.changePassword() },
	] as const;

	private readonly record = toSignal(this.authService.currentUser$.pipe(
		switchMap((user) => {
			if (this.profileUid !== user?.uid) {
				this.profileUid = user?.uid;
				this.profileVersion++;
				this.updates.set(undefined);
				this.saving.set(false);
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
			return defer(() => this.httpService.collection<User>(COLLECTION_SCHEMA.users).read(user.uid)).pipe(
				catchError(() => of(undefined)), startWith(undefined),
			);
		}),
		tap(record => {
			if (!record) return this.profileForm.reset();
			const { firstName, lastName, zipCode } = { ...record, ...untracked(this.updates) };
			this.profileForm.patchValue({ firstName, lastName, zipCode });
		}),
	));
	public readonly userProfile = computed(() => {
		const record = this.record();
		return record && { ...record, ...this.updates() };
	});

	public ngOnDestroy(): void {
		this.profileVersion++;
	}

	public updatePublicProfile(): Promise<void> {
		const info = this.profileForm.getRawValue() as ChangeUserInfo;
		return this.save('profile', this.profileForm, () => this.functions.changeAccountInformation(info), async (current) => {
			await this.authService.refreshCurrentUser();
			if (current()) {
				this.updates.set(info);
				this.profileForm.patchValue(info);
			}
		});
	}

	public changeEmailAddress(): Promise<void> {
		const { password, emailAddress } = this.changeEmailForm.getRawValue();
		return this.save('email', this.changeEmailForm, () => this.authService.changeEmailAddress(password!, emailAddress!), async (current) => {
			this.recoveringEmail.set(false);
			await this.emailChangedAlert();
			if (current()) this.changeEmailForm.reset();
		});
	}

	public changePassword(): Promise<void> {
		const { oldPassword, newPassword } = this.changePasswordForm.getRawValue();
		return this.save('password', this.changePasswordForm, () => this.authService.changePassword(oldPassword!, newPassword!), async () => {
			this.changePasswordForm.reset();
			await this.passwordChangedAlert();
		});
	}

	private async save(
		section: 'profile' | 'email' | 'password', form: AbstractControl,
		request: () => Promise<unknown>, onSaved: (current: () => boolean) => Promise<void>,
	): Promise<void> {
		if (this.saving()) return;
		if (!form.valid) return form.markAllAsTouched();
		const version = this.profileVersion;
		const current = (): boolean => this.profileVersion === version;
		const write = async (): Promise<void> => {
			if (!current()) return;
			await trackAnalyticsOperation(this.analytics, `${section}_update`, request);
			if (!current()) return;
			this.analytics.logEvent(section === 'profile' ? 'profile_update_info' : `profile_update_${section}`);
			await onSaved(current);
		};

		this.saving.set(true);
		try {
			if (section === 'profile') await this.dialogs.whileLoading(this.translate.instant('PROFILE.UPDATING'), write);
			else await write();
		} catch (error) {
			// Email recovery can sign out and back in, and checks the restored account itself.
			const recovered = section === 'email' && await this.emailRecovery.recover(error);
			if (recovered || current()) await this.errorHandler.handleError(error as IError);
			if (section !== 'password') return;
		} finally {
			if (current()) this.saving.set(false);
		}
		if (current()) await this.router.navigate(['/pre-registration/profile']);
	}

	public async emailChangedAlert(): ReturnType<ShopAlert['onDidDismiss']> {
		const alert = await this.dialogs.notify('PROFILE.DONE', 'PROFILE.EMAIL_UPDATED', 'Ok');
		return alert.onDidDismiss();
	}

	public async passwordChangedAlert(): ReturnType<ShopAlert['onDidDismiss']> {
		const alert = await this.dialogs.notify('PROFILE.PASSWORD_CHANGED', 'PROFILE.PASSWORD_CHANGED_TEXT', 'Ok');
		return alert.onDidDismiss();
	}
}
