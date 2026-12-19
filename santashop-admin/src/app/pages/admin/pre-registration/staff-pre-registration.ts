import { LoadingController } from '@santashop/core/ui';
import { Injectable, inject } from '@angular/core';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';
import { Registration, requiresAppointmentReview } from '@santashop/models';
import { presentAdminAlert, withAdminLoading } from '../../../shared/preferences/admin-overlays';
import { registrationChildren } from '../../../shared/helpers/registration-children';
import { LookupService } from '../../../shared/services/lookup.service';
import { StaffRegistration } from '../staff-registration';

@Injectable()
export class StaffPreRegistration extends StaffRegistration {
	private readonly searchService = inject(LookupService);
	private readonly functions = inject(FunctionsWrapper);
	private readonly loadingController = inject(LoadingController);

	constructor() {
		super(false);
	}

	public submit(): Promise<void> {
		return this.saveFamily(async (current) => {
			const registration = {
				...this.form.getRawValue(), children: registrationChildren(this.children()),
			} as Registration;
			this.form.disable();
			try {
				const matches = await this.searchService.searchUsersByEmailAddress(registration.emailAddress ?? '');
				if (!current()) return;
				if (matches.length) {
					await presentAdminAlert(this.alertController, () => ({
						header: 'Error registering', subHeader: 'This customer already has an account.',
						message: 'You cannot create another account with this email address',
						buttons: ['OK'],
					}));
					return;
				}
				await withAdminLoading(this.loadingController, 'Please wait...', async () => {
					if (current()) await this.functions.callableWrapper<Registration, string>('callableAdminPreRegister')(registration);
				});
			} catch (error) {
				if (!current()) return;
				const changed = requiresAppointmentReview(error);
				if (changed) {
					this.form.controls['dateTimeSlot'].reset();
					this.refreshSlots();
				}
				await presentAdminAlert(this.alertController, () => ({
					header: 'Error registering',
					subHeader: changed ? 'The selected appointment has changed.' : 'Something went wrong and this customer was not registered.',
					message: changed ? 'Pick a date and time' : (error as Error)?.message ?? String(error), buttons: ['OK'],
				}));
				return;
			} finally {
				if (current()) this.form.enable();
			}
			if (!current()) return;
			this.reset();
			this.refreshSlots();
			await presentAdminAlert(this.alertController, () => ({
				header: 'Registration Complete', subHeader: 'A confirmation email has been queued for the customer.',
				message: 'You can now register another customer.', buttons: ['OK'],
			}));
		});
	}
}
