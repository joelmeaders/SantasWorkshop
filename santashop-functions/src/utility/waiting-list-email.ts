import { GetSendQuotaCommand } from '@aws-sdk/client-ses';
import { isEmailSink } from '../../../scripts/load/functions/email-isolation';
import admin from '../firebase-admin';
import { EMAIL_TEMPLATE_KEYS, type WaitingListEmailPreview } from '../models';
import { escapeEmailHtml } from './email-links';
import { isEmailSendingEnabled } from './email-sending';
import { renderPublishedEmail, resolvePublishedEmailTemplate } from './email-templates';
import { emailCommand, emailSendOptions, getEmailSendClient } from './email-transport';
import { EVENT_DISPLAY_NAME, PASSWORD_RESET_CONTINUE_URL } from './runtime-config';

function campaignClient(): ReturnType<typeof getEmailSendClient> {
	if (isEmailSink()) throw new Error('Waiting-list campaigns are disabled during email isolation.');
	return getEmailSendClient();
}

export function waitingListLinks(): { registrationUrl: string; waitingListUrl: string } {
	const origin = new URL(PASSWORD_RESET_CONTINUE_URL).origin;
	return {
		registrationUrl: `${origin}/pre-registration/overview`,
		waitingListUrl: `${origin}/?mode=sign-in&waitingList=manage`,
	};
}

export async function loadWaitingListEmails(): Promise<WaitingListEmailPreview[]> {
	const profile = EMAIL_TEMPLATE_KEYS.waitingListCapacity;
	const values = { firstName: '{{firstName}}', eventName: EVENT_DISPLAY_NAME, ...waitingListLinks() };
	return Promise.all((['en', 'es'] as const).map(async (language) => {
		const published = await resolvePublishedEmailTemplate({ templateKey: profile, language });
		if (published.language !== language)
			throw new Error('Publish both waiting-list email languages before sending.');
		const { key, deliveryProfile, publishedRevisionId } = published.templateSummary;
		if (!publishedRevisionId || deliveryProfile !== profile)
			throw new Error('The waiting-list revision is unavailable.');
		const content = await renderPublishedEmail(published, values, true);
		return { language, templateKey: key, revisionId: publishedRevisionId, ...content };
	}));
}

export async function waitingListSendRate(): Promise<number> {
	const quota = await campaignClient().send(new GetSendQuotaCommand({}), emailSendOptions());
	const { MaxSendRate: rate = 0, Max24HourSend: limit = 0, SentLast24Hours: sent = 0 } = quota;
	if (!Number.isFinite(rate) || rate <= 0 || limit <= sent)
		throw new Error('SES sending quota is unavailable or exhausted.');
	// Leave provider capacity for confirmation and reminder messages.
	return Math.min(5, rate / 2);
}

export async function sendWaitingListEmail(
	email: string, firstName: string, template: WaitingListEmailPreview,
): Promise<string> {
	const replace = (value: string, name = firstName): string => value.replace(/{{\s*firstName\s*}}/g, () => name);
	const response = await campaignClient().send(emailCommand(email, {
		subject: replace(template.subject),
		html: replace(template.html, escapeEmailHtml(firstName)),
		text: replace(template.text),
	}), emailSendOptions());
	if (!response.MessageId) throw new Error('SES acceptance was not confirmed.');
	return response.MessageId;
}

/** Emulator campaigns simulate the provider and never call SES. */
export async function waitingListSendingAllowed(): Promise<boolean> {
	if (process.env['FUNCTIONS_EMULATOR'] === 'true') {
		const fixture = (await admin.firestore().doc('_testConfig/emailSending').get()).data();
		return fixture?.['enabled'] === true && fixture['simulateWaitingList'] === true;
	}
	return !isEmailSink() && isEmailSendingEnabled();
}
