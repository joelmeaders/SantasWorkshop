import { AlertController, type ShopAlert } from '@santashop/core/ui';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService, type AuthSession } from '@santashop/core';
import { shareReplay, tap } from 'rxjs';

type AlertOptions = NonNullable<Parameters<AlertController['create']>[0]>;

@Injectable({ providedIn: 'root' })
export class RegistrationSession {
	private readonly alerts = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);
	private readonly notices = new Set<ShopAlert>();
	private readonly auth = inject(AuthService);
	public readonly identity = this.auth.session;
	public readonly uid$ = this.auth.uid$.pipe(
		tap(() => this.closeNotices()),
		takeUntilDestroyed(this.destroyRef),
		shareReplay(1),
	);

	constructor() {
		this.destroyRef.onDestroy(() => this.closeNotices());
	}

	public isCurrent(key: AuthSession | undefined): boolean {
		return key === this.identity() && !this.destroyRef.destroyed;
	}

	public async showNotice(key: AuthSession | undefined, options: AlertOptions): Promise<void> {
		if (!this.isCurrent(key)) return;
		const alert = await this.alerts.create(options);
		if (!this.isCurrent(key)) {
			await alert.dismiss();
			return;
		}

		await alert.present();
		if (!this.isCurrent(key)) {
			await alert.dismiss();
			return;
		}
		this.notices.add(alert);
		try {
			await alert.onDidDismiss();
		} finally {
			this.notices.delete(alert);
		}
	}

	private closeNotices(): void {
		for (const alert of this.notices) void alert.dismiss();
		this.notices.clear();
	}
}
