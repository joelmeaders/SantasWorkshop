import { Injectable, inject } from '@angular/core';
import { withAdminLoading } from '../preferences/admin-overlays';
import { LoadingController } from '@ionic/angular/standalone';
import type { CheckInRequest, OnSiteRegistrationRequest, Registration, ScanInputMethod } from '@santashop/models';
import { AdminCallables } from './admin-callables';
import { registrationChildren } from '../helpers/registration-children';

@Injectable({ providedIn: 'root' })
export class CheckInService extends AdminCallables {
	private readonly loadingController = inject(LoadingController);

	public async checkIn(
		registration: Registration,
		isEdit = false,
		inputMethod: ScanInputMethod = 'camera',
	): Promise<number> {
		if (!registration?.uid) throw new Error('Invalid registration');
		return withAdminLoading(this.loadingController, 'Saving check-in...', () => {
			const { uid, qrcode, zipCode, children } = registration;
			const request: CheckInRequest = {
				registration: { uid, qrcode, zipCode, children: registrationChildren(children), hasCheckedIn: true },
				inputMethod,
			};
			return this.invoke(isEdit ? 'checkInWithEdit' : 'checkIn', request);
		});
	}

	public onSiteRegistration(registration: OnSiteRegistrationRequest): Promise<number> {
		return withAdminLoading(this.loadingController, 'Saving registration...', () => this.invoke('onSiteRegistration', {
			...registration, children: registrationChildren(registration.children),
		}));
	}
}
