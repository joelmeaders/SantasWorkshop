import { SendTemplatedEmailCommand, type SendEmailCommand, type SESClient, type SendEmailCommandOutput } from '@aws-sdk/client-ses';
import { COLLECTION_SCHEMA, customerLanguageOrEnglish, type CustomerLanguage, type EmailTemplateSummary } from '../models';
import admin from '../firebase-admin';
import {
	EVENT_DISPLAY_NAME, REGISTRATION_EMAIL_RETURN_PATH, REGISTRATION_EMAIL_SOURCE, REGISTRATION_APP_URL,
} from './runtime-config';
import { escapeEmailHtml, normalizeEmailAppLinks } from './email-links';
import { emailCommand, emailSendOptions } from './email-transport';
import { getRegistrationQrCodeUrl } from './qrcodes';
import { formatRegistrationDateTime } from './date-time-format';
import { isCancellation, type EmailJob } from './registration-delivery';
import {
	buildEmailTemplateDataFromMappings, getEmailTemplateRevision, readEmailTemplateHtml,
	renderTemplateWithFieldValues, resolvePublishedEmailTemplate, type EmailTemplateRuntimeData,
} from './email-templates';

export interface ResolvedEmailPayload {
	uid: string;
	email: string;
	firstName: string;
	dateTime: string;
	code: string;
	qrCodeStoragePath?: string;
	templateKey?: string;
}

export interface RegistrationMessage {
	send: (client: SESClient) => Promise<SendEmailCommandOutput>;
	templateName: string;
	metadata: Record<string, unknown>;
	sinkContent?: unknown;
}

const createReminderEmailCommand = (
	messageDetails: Record<string, unknown>,
	toEmailAddress: string,
	template: string,
): SendTemplatedEmailCommand => {
	return new SendTemplatedEmailCommand({
		Destination: { ToAddresses: [toEmailAddress] },
		TemplateData: JSON.stringify(messageDetails),
		Source: REGISTRATION_EMAIL_SOURCE,
		Template: template,
		ReturnPath: REGISTRATION_EMAIL_RETURN_PATH,
	});
};

const createCancellationEmailCommand = (
	payload: ResolvedEmailPayload,
	language: CustomerLanguage = 'en',
): SendEmailCommand =>
	emailCommand(payload.email, {
		subject: language === 'es'
			? `Tu inscripción para ${EVENT_DISPLAY_NAME} fue cancelada`
			: `Your ${EVENT_DISPLAY_NAME} registration was cancelled`,
		text: language === 'es'
			? `Hola ${payload.firstName},\n\nTu inscripción para ${EVENT_DISPLAY_NAME} fue cancelada. Tu cita anterior (${payload.dateTime}) ya no está reservada y tu boleto anterior ya no es válido.\n\nSi deseas asistir, inicia sesión y completa una nueva inscripción: ${REGISTRATION_APP_URL}`
			: `Hello ${payload.firstName},\n\nYour registration for ${EVENT_DISPLAY_NAME} has been cancelled. Your previous appointment (${payload.dateTime}) is no longer reserved, and the confirmation code from your cancelled registration is no longer valid.\n\nIf you would like to attend, sign in and submit a new registration: ${REGISTRATION_APP_URL}`,
		html: `<div style="font-family:Arial,sans-serif;line-height:1.6"><p>${language === 'es' ? 'Hola' : 'Hello'} ${escapeEmailHtml(payload.firstName)},</p><p>${language === 'es' ? `Tu inscripción para ${escapeEmailHtml(EVENT_DISPLAY_NAME)} fue cancelada. Tu cita anterior (${escapeEmailHtml(payload.dateTime)}) ya no está reservada y tu boleto anterior ya no es válido.` : `Your registration for ${escapeEmailHtml(EVENT_DISPLAY_NAME)} has been cancelled. Your previous appointment (${escapeEmailHtml(payload.dateTime)}) is no longer reserved, and your previous ticket is no longer valid.`}</p><p>${language === 'es' ? 'Si deseas asistir, inicia sesión y completa una nueva inscripción.' : 'If you would like to attend, sign in and submit a new registration.'}</p><p><a href="${escapeEmailHtml(REGISTRATION_APP_URL)}" style="display:inline-block;padding:16px 24px;background:#155344;color:#fff;font-weight:bold;text-decoration:none;border-radius:8px">${language === 'es' ? 'Inscribirme de nuevo' : 'Register again'}</a></p></div>`,
	});

async function renderSinkContent(
	summary: EmailTemplateSummary, data: EmailTemplateRuntimeData,
): Promise<{ subject: string; html: string; text: string }> {
	const id = summary.publishedRevisionId;
	const revision = id && await getEmailTemplateRevision(summary.key, id);
	if (!revision) throw new Error('Published sink template revision is missing.');
	const html = await readEmailTemplateHtml(revision.htmlStoragePath);
	const fields = revision.fieldMappings.map((field) => ({
		...field,
		sampleValue: String(data[(field.mapping.trim() || field.name) as keyof EmailTemplateRuntimeData] ?? ''),
	}));
	const render = (value: string): string => renderTemplateWithFieldValues(value, fields);
	return {
		subject: render(revision.subjectPart),
		html: normalizeEmailAppLinks(render(html)),
		text: normalizeEmailAppLinks(render(revision.textPart ?? '')),
	};
}

export async function prepareMessage(
	payload: ResolvedEmailPayload, job: EmailJob, simulated: boolean,
): Promise<RegistrationMessage> {
	const profile = await admin.firestore().doc(`${COLLECTION_SCHEMA.users}/${payload.uid}`).get();
	const requestedLanguage = customerLanguageOrEnglish(profile.data()?.['preferredLanguage']);
	const cancellation = isCancellation(job);
	const templateKey = cancellation ? 'registration-cancellation' : payload.templateKey;
	let template;
	try {
		template = await resolvePublishedEmailTemplate({ templateKey, language: requestedLanguage });
	} catch (error) {
		// Only cancellations have a built-in bilingual message when no SES template is published.
		if (!cancellation || !(error instanceof Error) ||
			!error.message.includes('does not have a published SES template')) throw error;
	}
	const deliveredLanguage = template?.language ?? requestedLanguage;
	let dateTime = payload.dateTime;
	if (job.appointmentDateTime) {
		dateTime = formatRegistrationDateTime(job.appointmentDateTime, deliveredLanguage);
	} else if (cancellation && dateTime === 'your previous appointment' && deliveredLanguage === 'es') {
		dateTime = 'tu cita anterior';
	}
	const metadata = {
		requestedLanguage, deliveredLanguage,
		selectedTemplateKey: template?.templateSummary.key ?? 'registration-cancellation',
		selectedRevisionId: template?.templateSummary.publishedRevisionId ?? false,
		languageFallbackReason: template?.fallbackReason ?? false,
	};
	if (!template) {
		const command = createCancellationEmailCommand({ ...payload, dateTime }, deliveredLanguage);
		return {
			metadata, templateName: 'registration-cancellation',
			send: (client) => client.send(command, emailSendOptions()),
			sinkContent: command.input,
		};
	}

	const { templateName, templateSummary } = template;
	const data: EmailTemplateRuntimeData = {
		registrationUrl: REGISTRATION_APP_URL,
		firstName: payload.firstName,
		eventName: EVENT_DISPLAY_NAME,
		dateTime,
	};
	if (!cancellation) {
		data.code = payload.code;
		data.qrCodeUrl = await getRegistrationQrCodeUrl(payload.qrCodeStoragePath!);
	}
	const fields = buildEmailTemplateDataFromMappings(templateSummary.fieldMappings, data);
	const command = createReminderEmailCommand(fields, payload.email, templateName);
	return {
		metadata, templateName,
		send: (client) => client.send(command, emailSendOptions()),
		sinkContent: simulated ? await renderSinkContent(templateSummary, data) : undefined,
	};
}
