import { dismissSessionOverlays } from '@santashop/core/ui';
import { Router } from '@angular/router';
import { Injectable, Injector, signal, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '@santashop/core';
import { SHOPPER_ACCESS_WATCH } from './shopper-access-watch';
import { ShopperAccessService } from '../../core/services/shopper-access.service';
import { exhaustMap, EMPTY, distinctUntilChanged, map, pairwise, switchMap } from 'rxjs';

@Injectable()
export class ShopperSession {
	private readonly auth = inject(AuthService);
	private readonly router = inject(Router);
	private readonly watchAccess = inject(SHOPPER_ACCESS_WATCH, {
		optional: true,
	});
	private readonly injector = inject(Injector);
	public readonly sessionActive = signal(true);
	constructor() {
		if (this.watchAccess) {
			const watch = this.watchAccess;
			this.auth.uid$.pipe(
				switchMap(uid => uid ? watch().pipe(
					exhaustMap(async status => {
						this.sessionActive.set(false);
						try {
							return await this.injector.get(ShopperAccessService).handleLiveRestriction(uid, status);
						} catch (error) {
							console.error('Could not show the shopper access notice.', error);
							return true;
						}
					}),
				) : EMPTY),
				takeUntilDestroyed(),
			).subscribe(disabled => {
				if (!disabled) this.sessionActive.set(true);
			});
		}
		this.auth.currentUser$
			.pipe(
				map((user) => ({
					uid: user?.uid,
					recovery: this.auth.emailChangeRecovery,
				})),
				distinctUntilChanged(
					(a, b) => a.uid === b.uid && a.recovery === b.recovery,
				),
				pairwise(),
				takeUntilDestroyed(),
			)
			.subscribe(([previous, current]) => {
				if (current.recovery && current.recovery.uid === current.uid) {
					this.sessionActive.set(true);
					return;
				}
				if (previous.uid === current.uid) return;
				this.sessionActive.set(false);
				dismissSessionOverlays();
				void this.router.navigateByUrl('/', { replaceUrl: true });
			});
	}
}
