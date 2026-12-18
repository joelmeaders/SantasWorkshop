import { computed, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AuthService } from '@santashop/core/admin';
import { dismissSessionOverlays } from '@santashop/core/ui';
import type { Registration, ResolveRegistrationScanResult, ScanInputMethod } from '@santashop/models';
import { skip, take } from 'rxjs';
import { scanDate } from '../helpers/scan-date';

export function isBlockedScan(
	result?: ResolveRegistrationScanResult,
): result is Extract<ResolveRegistrationScanResult, { attempt: unknown }> {
	return result?.disposition === 'duplicate-accidental' ||
		result?.disposition === 'duplicate-risk' || result?.disposition === 'cancelled';
}

interface CheckInState {
	inputMethod: ScanInputMethod;
	registration?: Registration;
	blocked?: ResolveRegistrationScanResult & { scannedCode?: string };
	receipt?: { code: string; count: number };
}

/** A protected route and its scans belong to one signed-in staff member. */
@Injectable()
export class StaffSession {
	private readonly router = inject(Router);
	private readonly state = signal<CheckInState>({ inputMethod: 'camera' });
	private readonly signedIn = signal(true);
	public readonly active = this.signedIn.asReadonly();
	public readonly inputMethod = computed(() => this.state().inputMethod);
	public readonly registration = computed(() => this.state().registration);
	public readonly blockedScan = computed(() => this.state().blocked);
	public readonly checkin = computed(() => this.state().receipt);

	constructor() {
		// Observe sign-out even if the same account signs in again before the next render.
		inject(AuthService).uid$.pipe(skip(1), take(1), takeUntilDestroyed()).subscribe(() => {
			this.signedIn.set(false);
			this.reset();
			dismissSessionOverlays();
			void this.router.navigateByUrl('/', { replaceUrl: true });
		});
	}

	public setRegistration(registration: Registration, inputMethod: ScanInputMethod = 'camera'): void {
		if (!this.active()) return;
		// Cancelled shoppers without a replacement slot still show their previous appointment.
		const slot = registration.dateTimeSlot ?? registration.previousDateTimeSlot;
		const children = registration.children?.map(child => ({
			...child, dateOfBirth: scanDate(child.dateOfBirth) ?? child.dateOfBirth,
		}));
		this.state.set({
			inputMethod,
			registration: {
				...registration,
				...(children && { children }),
				...(slot && { dateTimeSlot: { ...slot, dateTime: scanDate(slot.dateTime) ?? slot.dateTime } }),
			},
		});
	}

	public setBlockedScan(result: ResolveRegistrationScanResult, scannedCode?: string): void {
		if (!this.active()) return;
		this.state.set({
			blocked: { ...result, scannedCode },
			inputMethod: 'attempt' in result ? result.attempt.inputMethod : this.inputMethod(),
		});
	}

	public resetRegistration(): void {
		this.state.update(state => ({ ...state, registration: undefined }));
	}

	public setCheckIn(count: number, code: string): void {
		if (this.active()) this.state.update(state => ({ ...state, receipt: { count, code } }));
	}

	public reset(): void {
		this.state.set({ inputMethod: 'camera' });
	}
}
