import { AlertController, type ShopAlert } from '@santashop/core/ui';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService, type AuthSession } from '@santashop/core';
import {
	BehaviorSubject, distinctUntilChanged, filter, fromEvent, merge, repeat, shareReplay, takeUntil, tap, timer,
	type MonoTypeOperatorFunction, type Observable,
} from 'rxjs';

/** Wait for each read to finish. A confirmed check-in cancels both the timer and resume events. */
export function refreshUntilCheckIn<T>(checkedIn$: Observable<boolean>): MonoTypeOperatorFunction<T> {
	return repeat({
		delay: () => merge(
			timer(60_000), fromEvent(document, 'visibilitychange'), fromEvent(window, 'online'),
		).pipe(
			filter(() => !document.hidden && navigator.onLine),
			takeUntil(checkedIn$.pipe(filter(Boolean))),
		),
	});
}

type AlertOptions = NonNullable<Parameters<AlertController['create']>[0]>;

@Injectable({ providedIn: 'root' })
export class RegistrationSession {
	private readonly alerts = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);
	private readonly notices = new Set<ShopAlert>();
	private readonly auth = inject(AuthService);
	public readonly identity = this.auth.session;
	private readonly checkedIn = new BehaviorSubject(false);
	public readonly hasCheckedIn$ = this.checkedIn.pipe(distinctUntilChanged());

	public confirmCheckIn(): void {
		this.checkedIn.next(true);
	}

	public readonly uid$ = this.auth.uid$.pipe(
		tap(() => {
			this.checkedIn.next(false);
			this.closeNotices();
		}),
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
