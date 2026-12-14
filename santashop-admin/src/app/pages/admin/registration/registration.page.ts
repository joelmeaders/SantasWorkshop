import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { OnSiteRegistrationRequest } from '@santashop/models';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { createAdminAlert } from '../../../shared/preferences/admin-overlays';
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

	public async checkIn(): Promise<void> {
		if (this.saving()) return;
		this.saving.set(true);
		const registration = (this.pendingSubmission ??= {
			...this.form.value,
			mutationId: crypto.randomUUID(),
			children: this.children(),
			uid: 'onsite',
			qrcode: 'onsite',
			dateTimeSlot: { id: 'onsite' },
		} as OnSiteRegistrationRequest);
		this.form.disable();

		try {
			const result: number =
				await this.checkinService.onSiteRegistration(registration);

			this.checkinContext.setCheckIn(
				result,
				registration.qrcode ?? 'onsite',
			);
			await this.router.navigate(['/admin/checkin/confirmation']);
		} catch (error: unknown) {
			const err = error as {
				details?: { code?: number };
				code?: string;
				message?: string;
			};
			if (
				[
					'functions/invalid-argument',
					'functions/permission-denied',
					'functions/failed-precondition',
				].includes(err.code ?? '')
			) {
				this.pendingSubmission = undefined;
				this.form.enable();
			}
			if (err.details?.code === 6) {
				this.checkinContext.reset();
				this.router.navigate([
					'/admin/checkin/duplicate',
					registration.uid,
				]);
				return;
			}

			const alert = await createAdminAlert(this.alertController, () => ({
				header: 'Error registering',
				subHeader: this.language.text('code: {{v0}}', {
					v0: err.code ?? 'unknown',
				}),
				message:
					this.language.text(
						this.pendingSubmission
							? 'The result is uncertain. Retry to recover the same family submission.'
							: 'Correct the registration details and submit again.',
					) +
					' ' +
					(err?.message ?? String(error)),
			}));

			await alert.present();
			this.checkinContext.reset();
			await alert.onDidDismiss();
		} finally {
			this.saving.set(false);
		}
	}

	public override reset(): void {
		this.pendingSubmission = undefined;
		super.reset();
		this.form.enable();
	}
}
