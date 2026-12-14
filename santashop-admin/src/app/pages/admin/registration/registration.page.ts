import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { OnSiteRegistrationRequest } from '@santashop/models';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { presentAdminAlert } from '../../../shared/preferences/admin-overlays';
import { CheckInContextService } from '../../../shared/services/check-in-context.service';
import { CheckInService } from '../../../shared/services/check-in.service';
import { StaffRegistration, registrationImports } from '../staff-registration';

@Component({
	selector: 'admin-registration',
	templateUrl: '../staff-registration.html',
	styleUrls: ['./registration.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: registrationImports,
})
export class RegistrationPage extends StaffRegistration {
	public readonly language = inject(AdminLanguageService);
	private readonly checkinService = inject(CheckInService);
	private readonly checkinContext = inject(CheckInContextService);
	private readonly router = inject(Router);
	private pendingSubmission?: OnSiteRegistrationRequest;

	constructor() {
		super(true);
	}

	protected submit(): Promise<void> {
		return this.checkIn();
	}

	public checkIn(): Promise<void> {
		return this.saveFamily(async (current) => {
			// After an uncertain response retry the exact family and receipt, even if navigation failed.
			const registration = (this.pendingSubmission ??= {
				...this.form.getRawValue(), mutationId: crypto.randomUUID(), children: this.children(),
				uid: 'onsite', qrcode: 'onsite', dateTimeSlot: { id: 'onsite' },
			} as OnSiteRegistrationRequest);
			this.form.disable();
			try {
				const count = await this.checkinService.onSiteRegistration(registration);
				if (!current()) return;
				this.checkinContext.setCheckIn(count, registration.qrcode ?? 'onsite');
				await this.router.navigate(['/admin/checkin/confirmation']);
			} catch (error) {
				if (!current()) return;
				const err = error as { details?: { code?: number }; code?: string; message?: string };
				if (['functions/invalid-argument', 'functions/permission-denied', 'functions/failed-precondition'].includes(err?.code ?? '')) {
					this.pendingSubmission = undefined;
					this.form.enable();
				}
				this.checkinContext.reset();
				if (err?.details?.code === 6) {
					await this.router.navigate(['/admin/checkin/duplicate', registration.uid]);
					return;
				}

				const recovery = this.pendingSubmission
					? 'The result is uncertain. Retry to recover the same family submission.'
					: 'Correct the registration details and submit again.';
				const alert = await presentAdminAlert(this.alertController, () => ({
					header: 'Error registering',
					subHeader: this.language.text('code: {{v0}}', { v0: err?.code ?? 'unknown' }),
					message: `${this.language.text(recovery)} ${err?.message ?? String(error)}`,
					buttons: ['OK'],
				}));
				await alert.onDidDismiss();
			}
		});
	}

	public override reset(): void {
		this.pendingSubmission = undefined;
		super.reset();
	}
}
