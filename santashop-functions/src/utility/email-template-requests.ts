import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type {
	EmailTemplateContent, EmailTemplateRevision, EmailTemplateSummary,
} from '@santashop/models';
import { isAdminToken } from './capabilities';
import {
	requireArray, requireCallableData, requireOptionalTrimmedString, requireTrimmedString, withCallableValidation,
} from './callable-validation';
import {
	getEmailTemplateRevision, getEmailTemplateSummary, normalizeEmailTemplateDeliveryProfile,
	normalizeEmailTemplateKey, validateEmailTemplateFieldMappings,
} from './email-templates';

type Request = CallableRequest<unknown>;

export function templateAdmin(
	request: Request, action: 'manage' | 'save' | 'publish' | 'send test' = 'manage',
): NonNullable<Request['auth']> {
	const auth = request.auth;
	if (!auth || !isAdminToken(auth.token) || (action === 'save' && !auth.uid)) {
		const verb = action === 'save' ? 'manage' : action;
		throw new HttpsError('permission-denied', `Only admins can ${verb} email templates.`);
	}
	return auth;
}

export function templateKey(data: Record<string, unknown>): string {
	return normalizeEmailTemplateKey(requireTrimmedString(data['key'], 'Template key'));
}

export function requestedTemplateKey(request: Request): string {
	templateAdmin(request);
	return withCallableValidation(() => templateKey(requireCallableData(request.data)));
}

export async function requestedTemplate(request: Request): Promise<{ key: string; template: EmailTemplateSummary }> {
	const key = requestedTemplateKey(request);
	return { key, template: await loadTemplate(key) };
}

async function loadTemplate(key: string): Promise<EmailTemplateSummary> {
	const template = await getEmailTemplateSummary(key);
	if (!template) throw new HttpsError('not-found', `Template ${key} was not found.`);
	return template;
}

export async function requestedRevision(request: Request, action: 'manage' | 'publish'): Promise<{
	key: string; template: EmailTemplateSummary; revision: EmailTemplateRevision;
}> {
	templateAdmin(request, action);
	const { key, id } = withCallableValidation(() => {
		const data = requireCallableData(request.data);
		const readId = action === 'publish' ? requireOptionalTrimmedString : requireTrimmedString;
		return { key: templateKey(data), id: readId(data['revisionId'], 'Revision ID') };
	});
	const template = await loadTemplate(key);
	const revisionId = id ?? template.currentRevisionId;
	if (!revisionId) {
		throw new HttpsError('failed-precondition', `Template ${key} does not have a saved revision to publish.`);
	}
	const revision = await getEmailTemplateRevision(key, revisionId);
	if (!revision) throw new HttpsError('not-found', `Revision ${revisionId} was not found for ${key}.`);
	return { key, template, revision };
}

export function deliveryProfile(data: Record<string, unknown>): EmailTemplateContent['deliveryProfile'] {
	return normalizeEmailTemplateDeliveryProfile(requireTrimmedString(data['deliveryProfile'], 'Delivery profile'));
}

export function templateContent(
	data: Record<string, unknown>, profile: EmailTemplateContent['deliveryProfile'], mode: 'save' | 'test',
): EmailTemplateContent & { html: string; textPart: string } {
	const subjectPart = requireTrimmedString(data['subjectPart'], 'Subject');
	const html = requireTrimmedString(data['html'], 'HTML');
	const textPart = requireOptionalTrimmedString(data['textPart'], 'Plain text') ?? '';
	if (mode === 'save') {
		for (const flag of ['seasonalReviewRequired', 'seasonalDetailsReviewed']) {
			if (data[flag] !== undefined && typeof data[flag] !== 'boolean') {
				throw new HttpsError('invalid-argument', 'Seasonal review fields must be boolean.');
			}
		}
		if (Buffer.byteLength(html + textPart, 'utf8') > 500000) {
			throw new HttpsError('invalid-argument', 'Template content must not exceed 500 KB.');
		}
	}
	const fieldMappings = validateEmailTemplateFieldMappings(
		profile, subjectPart, html + textPart, requireArray(data['fieldMappings'], 'Field mappings'),
	);
	return { deliveryProfile: profile, subjectPart, html, textPart, fieldMappings };
}
