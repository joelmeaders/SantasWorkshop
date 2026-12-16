import { Injectable } from '@angular/core';
import { AdminCallables } from '../../../../shared/services/admin-callables';
import type {
	WaitingListCampaign,
	WaitingListCampaignPreview,
	WaitingListCampaignRequest,
	StartWaitingListCampaignRequest,
} from '@santashop/models';

@Injectable({ providedIn: 'root' })
export class WaitingListCampaignService extends AdminCallables {
	public preview(): Promise<WaitingListCampaignPreview> {
		return this.invoke('previewWaitingListCampaign', {});
	}

	public start(request: StartWaitingListCampaignRequest): Promise<WaitingListCampaign> {
		return this.invoke('startWaitingListCampaign', request);
	}

	public read(campaignId: string): Promise<WaitingListCampaign> {
		return this.invoke('getWaitingListCampaign', { campaignId } satisfies WaitingListCampaignRequest);
	}

	public list(): Promise<WaitingListCampaign[]> {
		return this.invoke('listWaitingListCampaigns', {});
	}

	public resume(campaignId: string): Promise<WaitingListCampaign> {
		return this.invoke('resumeWaitingListCampaign', { campaignId } satisfies WaitingListCampaignRequest);
	}
}
