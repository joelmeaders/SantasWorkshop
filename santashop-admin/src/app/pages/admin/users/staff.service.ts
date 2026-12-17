import { StaffAccess } from '@santashop/core/admin/firestore';
import { AlertController, LoadingController, ModalController } from '@santashop/core/ui';
import { linkedSignal, signal, Injectable, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type DeleteStaffUser, COLLECTION_SCHEMA, STAFF_PASSWORD_MIN_LENGTH, type CreateStaffUser, type StaffAccount, type StaffRole, type UpdateStaffUser } from '@santashop/models';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { adminMessage, confirmAdminAction, presentAdminAlert, withAdminLoading } from '../../../shared/preferences/admin-overlays';
import { UserEditorComponent } from './user-editor.component';
import { staffRoleLabels } from './staff-account-editor';
import { AdminCallables } from '../../../shared/services/admin-callables';
import { orderBy } from 'firebase/firestore/lite';
import { AdminReadRepository } from '../../../shared/services/admin-read-repository.service';

@Injectable()
export class StaffService extends AdminCallables {
	private readonly directory = inject(AdminReadRepository).collection<StaffAccount>(COLLECTION_SCHEMA.staff);
	private readonly revision = signal(0);
	private readonly roster = rxResource({
		params: this.revision,
		stream: () => this.directory.readMany([orderBy('displayName', 'asc')], 'uid'),
	});
	public readonly loadingRoster = this.roster.isLoading;
	public readonly error = this.roster.error;
	// Keep the last successful roster visible during refresh and on a failed read.
	public readonly accounts = linkedSignal<StaffAccount[] | undefined, StaffAccount[]>({
		source: () => this.roster.hasValue() ? this.roster.value() : undefined,
		computation: (accounts, previous) => accounts ?? previous?.value ?? [],
	});

	private readonly language = inject(AdminLanguageService);
	private readonly modal = inject(ModalController);
	private readonly alerts = inject(AlertController);
	private readonly loading = inject(LoadingController);
	public readonly isOwner = inject(StaffAccess).isOwner;
	public readonly actions = [
		{ label: 'Edit user', icon: 'create-outline', run: (user: StaffAccount): Promise<void> => this.editUser(user) },
		{ label: 'Reset password', icon: 'key-outline', run: (user: StaffAccount): Promise<void> => this.resetPassword(user) },
		{ label: 'Delete user', icon: 'trash-outline', color: 'danger', run: (user: StaffAccount): Promise<void> => this.deleteUser(user) },
	];

	public roleLabel(role: StaffRole): string {
		return staffRoleLabels[role] ?? role;
	}

	public canManage(account: Pick<StaffAccount, 'roles'>): boolean {
		return this.isOwner() || (!account.roles.includes('admin') && !account.roles.includes('registration-review'));
	}

	public addUser(): Promise<void> {
		return this.presentEditor();
	}

	public editUser(account: StaffAccount): Promise<void> {
		return this.presentEditor(account);
	}

	public async resetPassword(account: StaffAccount): Promise<void> {
		if (!this.canManage(account)) return;
		let newPassword = '';
		const alert = await presentAdminAlert(this.alerts, () => ({
			header: 'Reset Password',
			message: this.language.text('Set a new password for {{v0}}.', { v0: account.displayName }),
			inputs: [{
				name: 'password', type: 'password', placeholder: 'New password (min 8 characters)',
				attributes: { minlength: STAFF_PASSWORD_MIN_LENGTH, autocomplete: 'new-password' },
			}],
			buttons: [
				{ text: 'Cancel', role: 'cancel' },
				{
					text: 'Save', role: 'confirm',
					handler: ({ password = '' }: { password?: string }): boolean => {
						newPassword = password?.length >= STAFF_PASSWORD_MIN_LENGTH ? password : '';
						return !!newPassword;
					},
				},
			],
		}));
		const { role } = await alert.onDidDismiss();
		if (role !== 'confirm' || !newPassword || !this.canManage(account)) return;
		await this.runWithFeedback(() => this.updateStaffUser({ uid: account.uid, newPassword }),
			'Updating password…', 'Password updated.');
	}

	public async deleteUser(account: StaffAccount): Promise<void> {
		if (!this.canManage(account)) return;
		const confirmed = await confirmAdminAction(this.alerts, () => ({
			header: 'Delete User',
			message: this.language.text('Delete {{v0}}? This cannot be undone.', { v0: account.displayName }),
		}), 'Delete', 'destructive');
		if (!confirmed || !this.canManage(account)) return;
		await this.runWithFeedback(() => this.deleteStaffUser(account.uid), 'Deleting user…', 'User deleted.');
	}

	private async presentEditor(account?: StaffAccount): Promise<void> {
		if (account && !this.canManage(account)) {
			await adminMessage(this.alerts, 'Owner access required', 'Only a project owner may alter an administrator.');
			return;
		}
		const modal = await this.modal.create({
			component: UserEditorComponent, componentProps: { account, isOwner: this.isOwner() },
		});
		await modal.present();
		const { role, data } = await modal.onDidDismiss<CreateStaffUser | UpdateStaffUser>();
		if (!data || (data.roles && !this.canManage({ roles: data.roles }))) return;
		if (role === 'create' && !account && 'emailAddress' in data) {
			await this.runWithFeedback(() => this.createStaffUser(data), 'Creating user…', 'User created.');
		} else if (role === 'update' && account && 'uid' in data && data.uid === account.uid && this.canManage(account)) {
			await this.runWithFeedback(() => this.updateStaffUser(data), 'Saving changes…', 'Changes saved.');
		}
	}

	private async runWithFeedback(
		action: () => Promise<unknown>, loadingMessage: string, successMessage: string,
	): Promise<void> {
		try {
			await withAdminLoading(this.loading, loadingMessage, action);
			await adminMessage(this.alerts, 'Success', successMessage);
		} catch (error) {
			const err = error as { details?: string; message?: string };
			await adminMessage(this.alerts, 'Something went wrong', err.details ?? err.message ?? 'Please try again.');
		}
	}

	public refresh(): void {
		this.revision.update(value => value + 1);
	}

	private async change<Input, Output>(name: string, input: Input): Promise<Output> {
		const result = await this.invoke<Input, Output>(name, input);
		this.refresh();
		return result;
	}

	public createStaffUser(data: CreateStaffUser): Promise<string> {
		return this.change<CreateStaffUser, string>('callableCreateStaffUser', data);
	}

	public updateStaffUser(data: UpdateStaffUser): Promise<void> {
		return this.change<UpdateStaffUser, void>('callableUpdateStaffUser', data);
	}

	public deleteStaffUser(uid: string): Promise<void> {
		return this.change<DeleteStaffUser, void>('callableDeleteStaffUser', { uid });
	}
}
