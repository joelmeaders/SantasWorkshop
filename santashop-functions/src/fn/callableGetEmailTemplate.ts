import type { CallableRequest } from 'firebase-functions/v2/https';
import type { EmailTemplateDetail, GetEmailTemplateRequest } from '@santashop/models';
import { listEmailTemplateRevisions, readEmailTemplateHtml } from '../utility/email-templates';
import { requestedTemplate } from '../utility/email-template-requests';

export default async function callableGetEmailTemplate(
	request: CallableRequest<GetEmailTemplateRequest>,
): Promise<EmailTemplateDetail> {
	const { key, template } = await requestedTemplate(request);
	const revisions = await listEmailTemplateRevisions(key);
	const current = revisions.find((revision) => revision.id === template.currentRevisionId);
	const currentHtml = current ? await readEmailTemplateHtml(current.htmlStoragePath) : undefined;
	return { template, revisions, currentHtml };
}
