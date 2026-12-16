import { Injectable } from '@angular/core';
import { AdminCallables } from './admin-callables';
import {
	PublicParametersSettingsResponse,
	PublishPublicParametersRequest,
	WaitingListSettingsResponse,
	PublishWaitingListSettingsRequest,
} from '@santashop/models';

@Injectable({ providedIn: 'root' })
export class AppSettingsService extends AdminCallables {
	public readWaitingList(): Promise<WaitingListSettingsResponse> {
		return this.invoke('readWaitingListSettings', {});
	}

	public publishWaitingList(request: PublishWaitingListSettingsRequest): Promise<WaitingListSettingsResponse> {
		return this.invoke('publishWaitingListSettings', request);
	}

	public read(): Promise<PublicParametersSettingsResponse> {
		return this.invoke('readPublicParametersSettings', {});
	}

	public publish(request: PublishPublicParametersRequest): Promise<PublicParametersSettingsResponse> {
		return this.invoke('publishPublicParametersSettings', request);
	}
}
