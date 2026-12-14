import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AlertController, IonButton, IonNote } from '@ionic/angular/standalone';
import {
	SHOPPER_ACCESS_REASONS, isShopperAccessReason, type AdminShopperAccessStatus, type SetShopperAccessRequest,
} from '@santashop/models';
import { BehaviorSubject, catchError, combineLatest, defer, map, of, startWith, switchMap } from 'rxjs';
import { reasonLabels } from '../../../../shared/helpers/review-reasons';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { createAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { AdminCallables } from '../../../../shared/services/admin-callables';

@Component({
	selector: 'admin-shopper-access-panel',
	imports: [AdminDatePipe, AdminTextPipe, IonButton, IonNote],
	templateUrl: './shopper-access-panel.component.html',
	styleUrl: './shopper-access-panel.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShopperAccessPanelComponent extends AdminCallables {
	private readonly alerts = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);

	public readonly uid = input.required<string>();
	public readonly emailAddress = input<string>();
	public readonly canManageAccess = input.required<boolean>();
	private readonly refresh = new BehaviorSubject<void>(undefined);

	public readonly access = toSignal(combineLatest([toObservable(this.uid), this.refresh]).pipe(
		switchMap(([uid]) => defer(() => this.invoke<{ uid: string }, AdminShopperAccessStatus>(
			'callableGetShopperAccess', { uid },
		)).pipe(
			map(({ disabled, audit }) => ({
				uid, disabled, kind: 'ready' as const,
				reason: audit?.reason ? reasonLabels[audit.reason] : undefined,
				disposition: audit?.disposition,
				updatedBy: audit?.updatedBy,
				updatedAt: audit?.updatedAt ? new Date(audit.updatedAt) : undefined,
			})),
			startWith({ uid, kind: 'loading' } as const),
			catchError(() => of({ uid, kind: 'error' } as const)),
		)),
	));
	public readonly busy = signal(false);
	public readonly failedUid = signal<string | undefined>(undefined);

	public loadAgain(): void {
		this.refresh.next();
	}

	public async changeAccess(disabled: boolean): Promise<void> {
		const uid = this.uid();
		const record = this.access();
		if (
			this.busy() ||
			!this.canManageCurrentShopper(uid) ||
			record?.uid !== uid ||
			record.kind !== 'ready' ||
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
			alert.remove();
			return undefined;
		}
		await alert.present();
		const { role } = await alert.onDidDismiss();
		if (role !== 'confirm') return undefined;
		return disabled ? request : { uid, disabled };
	}
}
