import { inject, Injectable, OnDestroy } from '@angular/core';
import {
	catchError, combineLatest, distinctUntilChanged, map, Observable, of, shareReplay,
	startWith, Subject, takeUntil,
} from 'rxjs';
import { type PublicParameters, defaultWaitingListSettings } from '@santashop/models';
import { filterNil } from '../helpers/rxjs-helpers';
import { PUBLIC_PARAMETERS_SOURCE } from '../tokens';

const sameSettings = <T>(previous: T, current: T): boolean => JSON.stringify(previous) === JSON.stringify(current);

@Injectable({ providedIn: 'root' })
export class AppStateService implements OnDestroy {
	private readonly source = inject(PUBLIC_PARAMETERS_SOURCE);
	private readonly destroy$ = new Subject<void>();
	private readonly publicDoc$ = this.source.publicParameters$.pipe(
		takeUntil(this.destroy$), filterNil(), distinctUntilChanged(sameSettings), shareReplay(1),
	);

	public prefersDark = globalThis.matchMedia('(prefers-color-scheme: dark)').matches;

	public readonly waitingListSettings$ = (this.source.waitingListSettings$ ?? of(defaultWaitingListSettings())).pipe(
		distinctUntilChanged((a, b) => a.joiningEnabled === b.joiningEnabled && a.emailSendingEnabled === b.emailSendingEnabled),
		takeUntil(this.destroy$),
	);

	// A pending or failed settings read must never enable a staff operation.
	private adminFlag(key: keyof PublicParameters['admin']): Observable<boolean> {
		return this.publicDoc$.pipe(
			map(({ admin }) => admin[key]), startWith(false), catchError(() => of(false)), shareReplay(1),
		);
	}

	public readonly preRegistrationEnabled$ = this.adminFlag('preRegistrationEnabled');
	public readonly onsiteRegistrationEnabled$ = this.adminFlag('onsiteRegistrationEnabled');
	public readonly checkinEnabled$ = this.adminFlag('checkinEnabled');
	public readonly allowCancelRegistration$ = this.adminFlag('allowCancelRegistration');
	public readonly allowChangeRegistration$ = this.adminFlag('allowChangeRegistration');

	/** Resolve one notice per settings snapshot after startup. */
	public readonly operationalNotice$: Observable<'maintenance' | 'weather' | 'registration-closed' | undefined> =
		combineLatest([this.source.startupSettled$ ?? of(undefined), this.publicDoc$]).pipe(
			map(([, settings]) => {
				if (settings.maintenanceModeEnabled) return 'maintenance';
				if (settings.weatherModeEnabled) return 'weather';
				return settings.registrationEnabled ? undefined : 'registration-closed';
			}),
			distinctUntilChanged(), takeUntil(this.destroy$),
		);

	public readonly isMaintenanceModeEnabled$ = this.publicDoc$.pipe(map((value) => value.maintenanceModeEnabled));
	public readonly isRegistrationEnabled$ = this.publicDoc$.pipe(map((value) => value.registrationEnabled));
	public readonly shopClosedWeather$ = this.publicDoc$.pipe(map((value) => value.weatherModeEnabled));
	public readonly createAccountEnabled$ = this.publicDoc$.pipe(map((value) => value.createAccountEnabled));
	public readonly globalAlert$ = this.publicDoc$.pipe(
		map((doc) => doc.globalAlert ?? undefined), distinctUntilChanged(sameSettings), shareReplay(1),
	);
	public readonly messageDoc$ = this.publicDoc$.pipe(
		map(({ messageEn, messageEs }) => ({ messageEn, messageEs })), shareReplay(1),
	);

	public ngOnDestroy(): void {
		this.destroy$.next();
		this.destroy$.complete();
	}
}
