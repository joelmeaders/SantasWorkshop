import type { CallableRequest } from 'firebase-functions/v2/https';
import type { GetEmailTemplateRevisionRequest, GetEmailTemplateRevisionResponse } from '@santashop/models';
import { readEmailTemplateHtml } from '../utility/email-templates';
import { requestedRevision } from '../utility/email-template-requests';

export default async function callableGetEmailTemplateRevision(
	request: CallableRequest<GetEmailTemplateRevisionRequest>,
): Promise<GetEmailTemplateRevisionResponse> {
	const { template, revision } = await requestedRevision(request, 'manage');
	return { template, revision, html: await readEmailTemplateHtml(revision.htmlStoragePath) };
}
