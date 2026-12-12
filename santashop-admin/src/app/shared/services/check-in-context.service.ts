import { Injectable, inject } from '@angular/core';
import { Timestamp } from 'firebase/firestore';
import { BehaviorSubject, distinctUntilChanged, map, shareReplay } from 'rxjs';
import {
	Registration,
	type ResolveRegistrationScanResult,
	type ScanInputMethod,
} from '@santashop/models';
import { AuthService } from '@santashop/core/admin';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Injectable({
	providedIn: 'root',
})
export class CheckInContextService {
	private readonly inputMethod = new BehaviorSubject<ScanInputMethod>(
		'camera',
	);
	public readonly inputMethod$ = this.inputMethod.asObservable();

	private readonly blockedScan = new BehaviorSubject<
		(ResolveRegistrationScanResult & { scannedCode?: string }) | undefined
	>(undefined);
	public readonly blockedScan$ = this.blockedScan.asObservable();
	private readonly registration = new BehaviorSubject<
		Registration | undefined
	>(undefined);

	private readonly checkin = new BehaviorSubject<
		{ code: string; count: number } | undefined
	>(undefined);
	public readonly checkin$ = this.checkin.asObservable();

	public readonly currentRegistration$ = this.registration
		.asObservable()
		.pipe(
			map((registration) => {
				if (!registration) return;
				// Convert timestamp to date
				registration.children?.forEach((child) => {
					const birthDate = child.dateOfBirth as {
						seconds?: number;
						nanoseconds?: number;
					};
					if (!birthDate.seconds) return;
					child.dateOfBirth = new Timestamp(
						birthDate.seconds,
						birthDate.nanoseconds ?? 0,
					).toDate();
				});

				// If the person previously cancelled their registration
				// and did not pick a new slot, use the previous slot.
				if (
					!registration.dateTimeSlot &&
					registration.previousDateTimeSlot
				) {
					registration.dateTimeSlot =
						registration.previousDateTimeSlot;
				}

				// Convert timestamp to date
				if (!registration.dateTimeSlot?.dateTime) return registration;
				const slot = registration.dateTimeSlot.dateTime as {
					seconds?: number;
					nanoseconds?: number;
				};
				if (slot.seconds !== undefined) {
					registration.dateTimeSlot.dateTime = new Timestamp(
						slot.seconds,
						slot.nanoseconds ?? 0,
					).toDate();
				}

				return registration;
			}),
			shareReplay(1),
		);

	constructor() {
		inject(AuthService)
			.currentUser$.pipe(
				map((user) => user?.uid),
				distinctUntilChanged(),
				takeUntilDestroyed(),
			)
			.subscribe(() => this.reset());
	}

	public setRegistration(
		registration?: Registration,
		inputMethod: ScanInputMethod = 'camera',
	): void {
		this.registration.next(registration);
		this.inputMethod.next(inputMethod);
		this.blockedScan.next(undefined);
	}

	public setBlockedScan(
		result: ResolveRegistrationScanResult,
		scannedCode?: string,
	): void {
		this.blockedScan.next({ ...result, scannedCode });
		if ('attempt' in result)
			this.inputMethod.next(result.attempt.inputMethod);
	}

	public resetRegistration(): void {
		this.registration.next(undefined);
	}

	public setCheckIn(count: number, code: string): void {
		this.checkin.next({ count, code });
	}

	public reset(): void {
		this.registration.next(undefined);
		this.checkin.next(undefined);
		this.blockedScan.next(undefined);
		this.inputMethod.next('camera');
	}
}
