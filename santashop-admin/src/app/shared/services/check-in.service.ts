import { Injectable, inject } from '@angular/core';
import { LoadingController } from '@ionic/angular/standalone';
import type { CheckInRequest, OnSiteRegistrationRequest, Registration, ScanInputMethod } from '@santashop/models';
import { AdminCallables } from './admin-callables';
import { registrationChildren } from '../helpers/registration-children';

@Injectable({ providedIn: 'root' })
export class CheckInService extends AdminCallables {
	private readonly loadingController = inject(LoadingController);

	private async save(message: string, submit: () => Promise<number>): Promise<number> {
		const loading = await this.loadingController.create({ message, translucent: true, backdropDismiss: false });
		await loading.present();
		try {
			return await submit();
		} finally {
			if (await this.loadingController.getTop()) await this.loadingController.dismiss();
		}
	}

	public async checkIn(
		registration: Registration,
		isEdit = false,
		inputMethod: ScanInputMethod = 'camera',
	): Promise<number> {
		if (!registration?.uid) throw new Error('Invalid registration');
		return this.save('Saving check-in...', () => {
			const { uid, qrcode, zipCode, children } = registration;
			const request: CheckInRequest = {
				registration: { uid, qrcode, zipCode, children: registrationChildren(children), hasCheckedIn: true },
				inputMethod,
			};
			return this.invoke(isEdit ? 'checkInWithEdit' : 'checkIn', request);
		});
	}

	public onSiteRegistration(registration: OnSiteRegistrationRequest): Promise<number> {
		return this.save('Saving registration...', () => this.invoke('onSiteRegistration', {
			...registration, children: registrationChildren(registration.children),
		}));
	}
}
