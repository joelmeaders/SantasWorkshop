import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AnalyticsWrapper } from '@santashop/core/admin/firestore';
import type { Registration } from '@santashop/models';
import {
	IonButton,
	IonContent,
	IonItem,
	IonLabel,
	IonList,
} from '@ionic/angular/standalone';
import { map, tap } from 'rxjs';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { CheckInContextService } from '../../../../shared/services/check-in-context.service';

const asDate = (value: unknown): Date | undefined => {
	if (value instanceof Date) return value;
	if (
		typeof value === 'object' &&
		value !== null &&
		'toDate' in value &&
		typeof value.toDate === 'function'
	) {
		return value.toDate() as Date;
	}
	return undefined;
};

@Component({
	selector: 'admin-duplicate',
	templateUrl: './duplicate.page.html',
	styleUrls: ['./duplicate.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		HeaderComponent,
		AdminDatePipe,
		IonButton,
		IonContent,
		IonItem,
		IonLabel,
		IonList,
	],
})
export class DuplicatePage {
	private readonly context = inject(CheckInContextService);
	private readonly router = inject(Router);
	private readonly analytics = inject(AnalyticsWrapper);

	public readonly result = toSignal(
		this.context.blockedScan$.pipe(
			map((result) => {
				if (!result || !('attempt' in result)) return undefined;

				const { registration, attempt, cancellation } = result;
				const code = result.scannedCode ?? registration.qrcode;
				const priorEventOn = asDate(attempt.priorEventOn);
				const currentCancelledOn = asDate(registration.cancelledOn);

				// An old code can resolve the same account after a new registration.
				// Use the current details only if they still describe this cancellation.
				const matchesCancellation =
					!registration.registrationSubmittedOn &&
					currentCancelledOn !== undefined &&
					cancellation?.supersededConfirmationCode === code &&
					cancellation?.replacementConfirmationCode ===
						registration.qrcode &&
					currentCancelledOn.getTime() ===
						asDate(cancellation?.cancelledOn)?.getTime();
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
						scannedOn: asDate(attempt.scannedOn),
						priorEventOn,
					},
				};
			}),
			tap((result) => {
				if (result)
					this.analytics.logEventWithParams(
						'admin_blocked_scan_view',
						{
							disposition: result.disposition,
						},
					);
			}),
		),
		{ initialValue: undefined },
	);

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
