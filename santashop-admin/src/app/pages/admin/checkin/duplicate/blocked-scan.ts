import { effect, computed, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AnalyticsWrapper } from '@santashop/core/admin/firestore';
import type { Registration } from '@santashop/models';
import { StaffSession } from '../../../../shared/services/staff-session';

import { scanDate } from '../../../../shared/helpers/scan-date';

@Injectable()
export class BlockedScan {
	private readonly context = inject(StaffSession);
	private readonly router = inject(Router);
	private readonly analytics = inject(AnalyticsWrapper);

	public readonly result = computed(() => {
		const result = this.context.blockedScan();
		if (!result || !('attempt' in result)) return undefined;

		const { registration, attempt, cancellation } = result;
		const code = result.scannedCode ?? registration.qrcode;
		const priorEventOn = scanDate(attempt.priorEventOn);
		const currentCancelledOn = scanDate(registration.cancelledOn);

		// An old code can resolve the same account after a new registration.
		// Use the current details only if they still describe this cancellation.
		const matchesCancellation =
			!registration.registrationSubmittedOn &&
			currentCancelledOn !== undefined &&
			cancellation?.supersededConfirmationCode === code &&
			cancellation?.replacementConfirmationCode ===
				registration.qrcode &&
			currentCancelledOn.getTime() ===
				scanDate(cancellation?.cancelledOn)?.getTime();
		const details =
			result.disposition !== 'cancelled' ||
			(code !== undefined && code === registration.qrcode) ||
			matchesCancellation
				? this.registrationDetails(registration)
				: undefined;

		return {
			...result,
			code,
			details,
			attempt: {
				...attempt,
				scannedOn: scanDate(attempt.scannedOn),
				priorEventOn,
			},
		};
	});

	constructor() {
		effect(() => {
			const result = this.result();
			if (result) this.analytics.logEventWithParams('admin_blocked_scan_view', { disposition: result.disposition });
		});
	}

	private registrationDetails(registration: Registration): {
		name: string;
		childCount?: number;
	} {
		return {
			name: [registration.firstName, registration.lastName]
				.map((name) => name?.trim())
				.filter(Boolean)
				.join(' '),
			childCount: registration.children?.length,
		};
	}

	public async startOver(): Promise<void> {
		this.context.reset();
		await this.router.navigate(['/admin/checkin/scan']);
	}
}
