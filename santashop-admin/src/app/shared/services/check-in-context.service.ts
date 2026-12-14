import { Injectable, inject } from '@angular/core';
import { scanDate } from '../helpers/scan-date';
import { BehaviorSubject, distinctUntilChanged, map } from 'rxjs';
import {
	Registration,
	type ResolveRegistrationScanResult,
	type ScanInputMethod,
} from '@santashop/models';
import { AuthService } from '@santashop/core/admin';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

export function isBlockedScan(
	result?: ResolveRegistrationScanResult,
): result is Extract<ResolveRegistrationScanResult, { attempt: unknown }> {
	return result?.disposition === 'duplicate-accidental' ||
		result?.disposition === 'duplicate-risk' || result?.disposition === 'cancelled';
}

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

	public readonly currentRegistration$ = this.registration.asObservable();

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
		if (registration) {
			for (const child of registration.children ?? []) {
				child.dateOfBirth = scanDate(child.dateOfBirth) ?? child.dateOfBirth;
			}
			// Cancelled shoppers without a replacement slot still show their previous appointment.
			if (!registration.dateTimeSlot && registration.previousDateTimeSlot) {
				registration.dateTimeSlot = registration.previousDateTimeSlot;
			}
			const slot = registration.dateTimeSlot;
			if (slot?.dateTime) slot.dateTime = scanDate(slot.dateTime) ?? slot.dateTime;
		}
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
