import type { CallableRequest } from 'firebase-functions/v2/https';
import type { EmailTemplateSummary } from '@santashop/models';
import { listEmailTemplateSummaries } from '../utility/email-templates';
import { templateAdmin } from '../utility/email-template-requests';

export default async function callableListEmailTemplates(
	request: CallableRequest<unknown>,
): Promise<EmailTemplateSummary[]> {
	templateAdmin(request);
	return listEmailTemplateSummaries();
}
