import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
	AlertController, LoadingController, ModalController, IonContent, IonList, IonItem, IonLabel,
	IonButton, IonButtons, IonIcon, IonBadge, IonNote, IonFab, IonFabButton,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { add, createOutline, keyOutline, trashOutline } from 'ionicons/icons';
import { AuthService } from '@santashop/core/admin/firestore';
import { STAFF_PASSWORD_MIN_LENGTH, type CreateStaffUser, type StaffAccount, type StaffRole, type UpdateStaffUser } from '@santashop/models';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { adminMessage, confirmAdminAction, presentAdminAlert, withAdminLoading } from '../../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';
import { StaffService } from './staff.service';
import { UserEditorComponent, staffRoleLabels } from './user-editor.component';

@Component({
	selector: 'admin-users',
	templateUrl: './users.page.html',
	styleUrls: ['./users.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, IonContent, IonList, IonItem, IonLabel, IonButton,
		IonButtons, IonIcon, IonBadge, IonNote, IonFab, IonFabButton,
	],
})
export class UsersPage {
	private readonly language = inject(AdminLanguageService);
	private readonly staff = inject(StaffService);
	private readonly modal = inject(ModalController);
	private readonly alerts = inject(AlertController);
	private readonly loading = inject(LoadingController);
	public readonly isOwner = toSignal(inject(AuthService).isOwner$, { initialValue: false });
	public readonly staffAccounts = toSignal(this.staff.staffAccounts$, { initialValue: [] });
	public readonly staffState = toSignal(this.staff.state$, {
		initialValue: { status: 'loading' as const, accounts: [] },
	});
	protected readonly actions = [
		{ label: 'Edit user', icon: 'create-outline', run: (user: StaffAccount): Promise<void> => this.editUser(user) },
		{ label: 'Reset password', icon: 'key-outline', run: (user: StaffAccount): Promise<void> => this.resetPassword(user) },
		{ label: 'Delete user', icon: 'trash-outline', color: 'danger', run: (user: StaffAccount): Promise<void> => this.deleteUser(user) },
	];

	constructor() {
		addIcons({ add, createOutline, keyOutline, trashOutline });
	}

	public refresh(): void {
		this.staff.refresh();
	}

	public ionViewWillEnter(): void {
		this.refresh();
	}

	public roleLabel(role: StaffRole): string {
		return staffRoleLabels[role] ?? role;
	}

	public canManage(account: Pick<StaffAccount, 'roles'>, owner = this.isOwner()): boolean {
		return owner || (!account.roles.includes('admin') && !account.roles.includes('registration-review'));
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
		await this.runWithFeedback(() => this.staff.updateStaffUser({ uid: account.uid, newPassword }),
			'Updating password…', 'Password updated.');
	}

	public async deleteUser(account: StaffAccount): Promise<void> {
		if (!this.canManage(account)) return;
		const confirmed = await confirmAdminAction(this.alerts, () => ({
			header: 'Delete User',
			message: this.language.text('Delete {{v0}}? This cannot be undone.', { v0: account.displayName }),
		}), 'Delete', 'destructive');
		if (!confirmed || !this.canManage(account)) return;
		await this.runWithFeedback(() => this.staff.deleteStaffUser(account.uid), 'Deleting user…', 'User deleted.');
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
			await this.runWithFeedback(() => this.staff.createStaffUser(data), 'Creating user…', 'User created.');
		} else if (role === 'update' && account && 'uid' in data && data.uid === account.uid && this.canManage(account)) {
			await this.runWithFeedback(() => this.staff.updateStaffUser(data), 'Saving changes…', 'Changes saved.');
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
}
