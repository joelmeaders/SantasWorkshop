import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AlertController } from '@ionic/angular/standalone';
import { AuthService } from '@santashop/core';
import { shareReplay, tap } from 'rxjs';

type AlertOptions = NonNullable<Parameters<AlertController['create']>[0]>;

@Injectable({ providedIn: 'root' })
export class RegistrationSession {
	private readonly alerts = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);
	private readonly notices = new Set<HTMLIonAlertElement>();
	private generation = 0;
	private identity = '0:';

	// A pending action can outlive the last Firestore subscriber. Keep observing
	// sign-outs, including a sign-out followed by a return to the same account.
	public readonly uid$ = inject(AuthService).uid$.pipe(
		tap(uid => {
			this.identity = `${++this.generation}:${uid ?? ''}`;
			this.closeNotices();
		}),
		takeUntilDestroyed(this.destroyRef),
		shareReplay(1),
	);

	constructor() {
		this.destroyRef.onDestroy(() => this.closeNotices());
	}

	public get key(): string {
		return this.identity;
	}

	public isCurrent(key: string): boolean {
		return key === this.identity && !this.destroyRef.destroyed;
	}

	public async showNotice(key: string, options: AlertOptions): Promise<void> {
		if (!this.isCurrent(key)) return;
		const alert = await this.alerts.create(options);
		if (!this.isCurrent(key)) {
			// Ionic cannot dismiss an overlay until it has been presented.
			alert.remove();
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
