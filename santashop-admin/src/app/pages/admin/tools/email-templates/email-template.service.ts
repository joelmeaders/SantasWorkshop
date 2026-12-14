import { Injectable } from '@angular/core';
import { AdminCallables } from '../../../../shared/services/admin-callables';
import type {
	EmailTemplateDetail,
	EmailTemplateSummary,
	DeleteEmailTemplateRequest,
	GetEmailTemplateRequest,
	GetEmailTemplateRevisionRequest,
	GetEmailTemplateRevisionResponse,
	PublishEmailTemplateRequest,
	PublishEmailTemplateResponse,
	SaveEmailTemplateRevisionRequest,
	SaveEmailTemplateRevisionResponse,
	SendTestEmailTemplateRequest,
	SendTestEmailTemplateResponse,
} from '@santashop/models';

@Injectable({ providedIn: 'root' })
export class EmailTemplateService extends AdminCallables {
	public listEmailTemplates(): Promise<EmailTemplateSummary[]> {
		return this.invoke('callableListEmailTemplates', {});
	}

	public getEmailTemplate(key: string): Promise<EmailTemplateDetail> {
		return this.invoke('callableGetEmailTemplate', { key } satisfies GetEmailTemplateRequest);
	}

	public getEmailTemplateRevision(request: GetEmailTemplateRevisionRequest): Promise<GetEmailTemplateRevisionResponse> {
		return this.invoke('callableGetEmailTemplateRevision', request);
	}

	public saveEmailTemplateRevision(request: SaveEmailTemplateRevisionRequest): Promise<SaveEmailTemplateRevisionResponse> {
		return this.invoke('callableSaveEmailTemplateRevision', request);
	}

	public publishEmailTemplate(request: PublishEmailTemplateRequest): Promise<PublishEmailTemplateResponse> {
		return this.invoke('callablePublishEmailTemplate', request);
	}

	public async deleteEmailTemplate(key: string): Promise<void> {
		await this.functions.callableWrapper<DeleteEmailTemplateRequest, void>('callableDeleteEmailTemplate')({ key });
	}

	public sendTestEmailTemplate(request: SendTestEmailTemplateRequest): Promise<SendTestEmailTemplateResponse> {
		return this.invoke('callableSendTestEmailTemplate', request);
	}
}
