import { emailCommand, emailSendOptions, getEmailSendClient } from '../utility/email-transport';
import { isEmailSink, recordSimulatedEmail } from '../../../scripts/load/functions/email-isolation';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { SendTestEmailTemplateRequest, SendTestEmailTemplateResponse } from '@santashop/models';
import {
	normalizeEmailLanguage, prepareEmailTemplateHtmlForSes, renderTemplateWithFieldValues,
} from '../utility/email-templates';
import { REGISTRATION_APP_URL } from '../utility/runtime-config';
import { normalizeEmailAppLinks } from '../utility/email-links';
import { requireCallableData, requireEmailAddress, withCallableValidation } from '../utility/callable-validation';
import { deliveryProfile, templateAdmin, templateContent } from '../utility/email-template-requests';
import { isEmailSendingEnabled } from '../utility/email-sending';

export default async function callableSendTestEmailTemplate(
	request: CallableRequest<SendTestEmailTemplateRequest>,
): Promise<SendTestEmailTemplateResponse> {
	templateAdmin(request, 'send test');
	const { recipientEmail, textPart, subjectPart, html, fieldMappings } = withCallableValidation(() => {
		const data = requireCallableData(request.data);
		normalizeEmailLanguage(data['language']);
		const profile = deliveryProfile(data);
		const recipientEmail = requireEmailAddress(data['recipientEmail'], 'Recipient email');
		return { recipientEmail, ...templateContent(data, profile, 'test') };
	});

	const previewFields = fieldMappings.map((field) => ({
		...field,
		sampleValue: (field.mapping || field.name) === 'registrationUrl' ? REGISTRATION_APP_URL : field.sampleValue,
	}));
	const render = (text: string): string => renderTemplateWithFieldValues(text, previewFields);
	const renderedSubject = render(subjectPart);
	const renderedHtml = normalizeEmailAppLinks(render(prepareEmailTemplateHtmlForSes(html)));
	const command = emailCommand(recipientEmail, {
		subject: renderedSubject, html: renderedHtml,
		text: textPart ? normalizeEmailAppLinks(render(textPart)) : undefined,
	});

	if (!(await isEmailSendingEnabled())) {
		throw new HttpsError('failed-precondition', 'Email sending is disabled. No email was sent.');
	}
	try {
		if (isEmailSink()) await recordSimulatedEmail('template-test', command.input);
		else await getEmailSendClient().send(command, emailSendOptions());
	} catch (error) {
		throw new HttpsError('internal', 'Failed to send the test email.',
			error instanceof Error ? error.message : String(error));
	}
	return { recipientEmail, renderedSubject, renderedHtml };
}
