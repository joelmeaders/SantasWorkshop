import { AlertController } from '@santashop/core/ui';
import { type Signal, computed, resource, DestroyRef, inject, signal } from '@angular/core';
import {
	SHOPPER_ACCESS_REASONS, isShopperAccessReason, type AdminShopperAccessStatus, type SetShopperAccessRequest,
} from '@santashop/models';
import { reasonLabels } from '../../../../shared/helpers/review-reasons';
import { createAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { AdminCallables } from '../../../../shared/services/admin-callables';

export class ShopperAccess extends AdminCallables {
	constructor(
		private readonly uid: Signal<string>,
		private readonly canManageAccess: Signal<boolean>,
		private readonly emailAddress: Signal<string | undefined>,
	) { super(); }

	private readonly alerts = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);
	private readonly status = resource({
		params: this.uid,
		loader: async ({ params: uid }) => {
			const { disabled, audit } = await this.invoke<{ uid: string }, AdminShopperAccessStatus>(
				'callableGetShopperAccess', { uid },
			);
			return {
				uid, disabled,
				reason: audit?.reason ? reasonLabels[audit.reason] : undefined,
				disposition: audit?.disposition,
				updatedBy: audit?.updatedBy,
				updatedAt: audit?.updatedAt ? new Date(audit.updatedAt) : undefined,
			};
		},
	});
	public readonly error = this.status.error;
	public readonly access = computed(() => this.status.status() === 'resolved' ? this.status.value() : undefined);
	public readonly busy = signal(false);
	public readonly failedUid = signal<string | undefined>(undefined);

	public loadAgain(): void {
		this.status.reload();
	}

	public async changeAccess(disabled: boolean): Promise<void> {
		const uid = this.uid();
		const record = this.access();
		if (
			this.busy() ||
			!this.canManageCurrentShopper(uid) ||
			record?.uid !== uid ||
			record.disabled === disabled
		)
			return;

		this.failedUid.set(undefined);
		this.busy.set(true);
		try {
			const action = await this.confirmAccessChange(uid, disabled);
			if (!action || record !== this.access() || !this.canManageCurrentShopper(uid)) return;
			await this.invoke('callableSetShopperAccess', action);
			if (this.canManageCurrentShopper(uid)) this.loadAgain();
		} catch {
			if (this.canManageCurrentShopper(uid)) this.failedUid.set(uid);
		} finally {
			if (!this.destroyRef.destroyed) this.busy.set(false);
		}
	}

	private canManageCurrentShopper(uid: string): boolean {
		return !this.destroyRef.destroyed && this.canManageAccess() && this.uid() === uid;
	}

	private async confirmAccessChange(uid: string, disabled: boolean): Promise<SetShopperAccessRequest | undefined> {
		let request: SetShopperAccessRequest | undefined;
		const email = this.emailAddress();
		const alert = await createAdminAlert(this.alerts, () => ({
			header: disabled ? 'Disable shopper access?' : 'Re-enable shopper access?',
			subHeader: email,
			message: disabled
				? 'Select a reason. This does not cancel a registration or send an email.'
				: 'This restores access only. It does not restore a canceled registration.',
			inputs: disabled ? SHOPPER_ACCESS_REASONS.map((value) => ({
				type: 'radio' as const, value, label: reasonLabels[value],
			})) : [],
			buttons: [
				{ text: 'Cancel', role: 'cancel' },
				{
					text: disabled ? 'Disable access' : 'Re-enable access',
					role: 'confirm',
					handler: (value: unknown): boolean => {
						if (!disabled) return true;
						if (!isShopperAccessReason(value)) return false;
						request = { uid, disabled, reason: value };
						return true;
					},
				},
			],
		}));
		if (!this.canManageCurrentShopper(uid)) {
			await alert.dismiss();
			return undefined;
		}
		await alert.present();
		const { role } = await alert.onDidDismiss();
		if (role !== 'confirm') return undefined;
		return disabled ? request : { uid, disabled };
	}
}
