import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LoadingController } from '@ionic/angular/standalone';
import { FunctionsWrapper, dateToCalendarString } from '@santashop/core/admin/firestore';
import { Registration } from '@santashop/models';
import { firstValueFrom } from 'rxjs';
import { createAdminAlert } from '../../../shared/preferences/admin-overlays';
import { SearchService } from '../search/search.service';
import { StaffRegistration, registrationImports } from '../staff-registration';

@Component({
	selector: 'admin-pre-registration',
	templateUrl: '../staff-registration.html',
	styleUrls: ['./pre-registration.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: registrationImports,
})
export class PreRegistrationPage extends StaffRegistration {
	private readonly searchService = inject(SearchService);
	private readonly functions = inject(FunctionsWrapper);
	private readonly loadingController = inject(LoadingController);

	constructor() {
		super(false);
	}

	protected submit(): Promise<void> {
		return this.register();
	}

	public async register(): Promise<void> {
		if (await this.checkIfCustomerExists()) return;

		const loading = await this.loadingController.create({
			message: 'Please wait...',
		});

		await loading.present();

		try {
			const registration = {
				...this.form.value,
				children: this.children().map((child) => ({
					...child,
					dateOfBirth: new Date(
						`${dateToCalendarString(child.dateOfBirth)}T00:00:00.000Z`,
					),
				})),
			} as Registration;

			await this.functions.callableWrapper<Registration, number>('callableAdminPreRegister')(registration);
		} catch (error: unknown) {
			const err = error as { message?: string };
			const alert = await createAdminAlert(this.alertController, () => ({
				header: 'Error registering',
				subHeader:
					'Something went wrong and this customer was not registered.',
				message: err?.message ?? String(error),
			}));

			await alert.present();
			return;
		} finally {
			await loading.dismiss();
		}

		this.reset();

		const alert = await createAdminAlert(this.alertController, () => ({
			header: 'Registration Complete',
			subHeader: 'A confirmation email has been queued for the customer.',
			message: 'You can now register another customer.',
			buttons: ['OK'],
		}));

		await alert.present();
	}

	public async checkIfCustomerExists(): Promise<boolean> {
		const email = this.form.value.emailAddress;
		const results = await firstValueFrom(
			this.searchService.searchUsersByEmailAddress(email),
		);

		if (results.length === 0) return false;

		const alert = await createAdminAlert(this.alertController, () => ({
			header: 'Error registering',
			subHeader: 'This customer already has an account.',
			message:
				'You cannot create another account with this email address',
			buttons: ['OK'],
		}));

		await alert.present();

		return true;
	}
}
