import { SESClient, SendEmailCommand, type SESClientConfig, type Content } from '@aws-sdk/client-ses';
import { REGISTRATION_EMAIL_RETURN_PATH, REGISTRATION_EMAIL_SOURCE, SES_REGION } from './runtime-config';

export function sesConfig(): SESClientConfig {
	return {
		region: SES_REGION,
		credentials: {
			accessKeyId: process.env['AWS_ACCESS_KEY_ID'],
			secretAccessKey: process.env['AWS_SECRET_ACCESS_KEY'],
		},
	} as SESClientConfig;
}

// A timeout can follow provider acceptance. Never let SDK retries repeat a payload.
export const EMAIL_SEND_BUDGET_MS = 25_000;
export const createEmailSendClient = (config: SESClientConfig): SESClient =>
	new SESClient({
		...config,
		maxAttempts: 1,
		requestHandler: config.requestHandler ?? {
			connectionTimeout: 5_000,
			requestTimeout: 20_000,
		},
	});

let client: SESClient | undefined;
export const getEmailSendClient = (): SESClient => (client ??= createEmailSendClient(sesConfig()));

export const emailSendOptions = (): { abortSignal: AbortSignal } => ({
	abortSignal: AbortSignal.timeout(EMAIL_SEND_BUDGET_MS),
});

const utf8 = (data: string): Content => ({ Charset: 'UTF-8', Data: data });

export function emailCommand(
	recipient: string, content: { subject: string; html: string; text?: string }, replyTo?: string,
): SendEmailCommand {
	return new SendEmailCommand({
		Destination: { ToAddresses: [recipient] },
		...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
		Source: REGISTRATION_EMAIL_SOURCE,
		ReturnPath: REGISTRATION_EMAIL_RETURN_PATH,
		Message: {
			Subject: utf8(content.subject),
			Body: {
				Html: utf8(content.html),
				...(content.text === undefined ? {} : { Text: utf8(content.text) }),
			},
		},
	});
}
