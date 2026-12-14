import {
	AWS_TEMPLATE_NAME_PATTERN, COLLECTION_SCHEMA, EMAIL_TEMPLATE_RUNTIME_FIELDS, TEMPLATE_KEY_PATTERN,
	customerLanguageOrEnglish, getTemplateValue, interpolateTemplate, isCustomerLanguage, isEmailTemplateDeliveryProfile,
	isSafeFieldPath, newestPublicationFirst, setTemplateValue, templateFieldNames, templateSamples,
	type CustomerLanguage, type EmailTemplateDeliveryProfile, type EmailTemplateFieldDefinition,
	type EmailTemplateRevision, type EmailTemplateSummary,
} from '@santashop/models';
import admin from '../firebase-admin';
import { normalizeEmailAppLinks } from './email-links';
import { CallableValidationError, requireArray, requireOptionalTrimmedString } from './callable-validation';

export interface EmailTemplateReferenceLike {
	templateKey?: string;
	language?: CustomerLanguage;
}

export interface EmailTemplateRuntimeData {
	registrationUrl?: string;
	waitingListUrl?: string;
	firstName: string;
	eventName: string;
	qrCodeUrl?: string;
	code?: string;
	dateTime: string;
}

export interface ResolvedPublishedEmailTemplate {
	templateName: string;
	templateSummary: EmailTemplateSummary;
	htmlStoragePath: string;
	language: CustomerLanguage;
	fallbackReason?: string;
}

const EMAIL_TEMPLATE_STORAGE_ROOT = 'emailTemplates';

export { isEmailTemplateDeliveryProfile };

export const getEmailTemplateDocPath = (key: string): string =>
	`${COLLECTION_SCHEMA.emailTemplates}/${key}`;

export const getEmailTemplateRevisionCollectionPath = (key: string): string =>
	`${getEmailTemplateDocPath(key)}/revisions`;

export const getEmailTemplateRevisionDocPath = (
	key: string,
	revisionId: string,
): string => `${getEmailTemplateRevisionCollectionPath(key)}/${revisionId}`;

export const getEmailTemplateRevisionStoragePath = (
	key: string,
	revisionId: string,
): string =>
	`${EMAIL_TEMPLATE_STORAGE_ROOT}/${key}/revisions/${revisionId}.html`;

export const normalizeEmailTemplateKey = (value: string): string => {
	const normalized = value.trim().toLowerCase();

	if (!TEMPLATE_KEY_PATTERN.test(normalized)) {
		throw new CallableValidationError(
			'Template key must use lowercase letters, numbers, and hyphens only.',
		);
	}

	return normalized;
};

export const normalizeEmailTemplateDeliveryProfile = (
	value: unknown,
): EmailTemplateDeliveryProfile => {
	if (typeof value !== 'string') {
		throw new CallableValidationError('Delivery profile must be a string.');
	}

	const normalized = value.trim().toLowerCase();
	if (!isEmailTemplateDeliveryProfile(normalized)) {
		throw new CallableValidationError(
			`Unsupported email template delivery profile: ${value}`,
		);
	}

	return normalized;
};

export const normalizeAwsTemplateName = (value: string): string => {
	const normalized = value.trim();

	if (!AWS_TEMPLATE_NAME_PATTERN.test(normalized)) {
		throw new CallableValidationError(
			'AWS template name must be 1-64 characters using letters, numbers, underscores, or hyphens.',
		);
	}

	return normalized;
};

export function normalizeEmailTemplateFieldDefinitions(
	fields: EmailTemplateFieldDefinition[],
): EmailTemplateFieldDefinition[] {
	const unique = new Map<string, EmailTemplateFieldDefinition>();
	const mappings = requireArray<EmailTemplateFieldDefinition>(fields, 'Field mappings');
	for (const [index, field] of mappings.entries()) {
		const label = `Field mapping ${index + 1}`;
		if (!field || typeof field !== 'object' || Array.isArray(field)) {
			throw new CallableValidationError(`${label} must be an object.`);
		}
		const path = (key: 'name' | 'mapping'): string => {
			const value = requireOptionalTrimmedString(field[key], `${label} ${key}`) ?? '';
			if (value && !isSafeFieldPath(value)) {
				throw new CallableValidationError(
					`${label} ${key} must use letters, numbers, underscores, and dots without empty path segments.`,
				);
			}
			return value;
		};

		const name = path('name');
		if (!name) continue;
		const mapping = path('mapping');
		const sampleValue = requireOptionalTrimmedString(field.sampleValue, `${label} sample value`) ?? '';
		const description = requireOptionalTrimmedString(field.description, `${label} description`);
		unique.set(name, { name, mapping, sampleValue, ...(description ? { description } : {}) });
	}
	return [...unique.values()];
}

export function extractHandlebarsFieldNames(...contents: string[]): string[] {
	try {
		return templateFieldNames(contents, 'strict');
	} catch (error) {
		throw new CallableValidationError(error instanceof Error ? error.message : String(error));
	}
}

export function validateHandlebarsSyntax(...contents: string[]): void {
	extractHandlebarsFieldNames(...contents);
}

export const buildEmailTemplateDataFromMappings = (
	fieldMappings: EmailTemplateFieldDefinition[],
	runtimeData: EmailTemplateRuntimeData,
): Record<string, unknown> => {
	const result: Record<string, unknown> = { ...runtimeData };

	for (const field of fieldMappings) {
		const mappingPath = field.mapping.trim() || field.name;
		const resolved = getTemplateValue(runtimeData, mappingPath);
		if (typeof resolved !== 'string') {
			continue;
		}

		setTemplateValue(result, field.name, resolved);
	}

	return result;
};

export const buildDirectTemplateDataFromFieldDefinitions = templateSamples;

export function renderTemplateWithFieldValues(
	template: string,
	fieldMappings: EmailTemplateFieldDefinition[],
): string {
	validateHandlebarsSyntax(template);
	return interpolateTemplate(template, templateSamples(fieldMappings),
		(value) => typeof value === 'string' ? value : '');
}

/** Render the HTML and field mappings from the same published revision. */
export async function renderPublishedEmail(
	{ templateSummary, htmlStoragePath }: ResolvedPublishedEmailTemplate,
	data: Partial<EmailTemplateRuntimeData>, requireFields = false,
): Promise<{ subject: string; html: string; text: string }> {
	const html = await readEmailTemplateHtml(htmlStoragePath);
	const fields = templateSummary.fieldMappings.map((field) => {
		const value = getTemplateValue(data, field.mapping.trim() || field.name);
		if (requireFields && typeof value !== 'string') throw new Error('Waiting-list template mapping is unavailable.');
		return { ...field, sampleValue: String(value ?? '') };
	});
	const render = (text: string): string => renderTemplateWithFieldValues(text, fields);
	return {
		subject: render(templateSummary.subjectPart),
		html: normalizeEmailAppLinks(render(html)),
		text: normalizeEmailAppLinks(render(templateSummary.textPart ?? '')),
	};
}

export function validateEmailTemplateFieldMappings(
	deliveryProfile: EmailTemplateDeliveryProfile,
	subjectPart: string,
	html: string,
	fieldMappings: EmailTemplateFieldDefinition[],
): EmailTemplateFieldDefinition[] {
	if (!isEmailTemplateDeliveryProfile(deliveryProfile)) {
		throw new CallableValidationError(`Unsupported email template delivery profile: ${String(deliveryProfile)}`);
	}

	const mappings = normalizeEmailTemplateFieldDefinitions(fieldMappings);
	const remaining = new Map(mappings.map((field) => [field.name, field]));
	const allowed = new Set(EMAIL_TEMPLATE_RUNTIME_FIELDS[deliveryProfile]);
	const check = (field: EmailTemplateFieldDefinition): void => {
		const runtimeField = field.mapping || field.name;
		if (!allowed.has(runtimeField)) {
			throw new CallableValidationError(`Mapping ${runtimeField} is not supported for ${deliveryProfile}.`);
		}
	};

	// Validate placeholders in text order before checking any unused mappings.
	for (const name of extractHandlebarsFieldNames(subjectPart, html)) {
		const mapping = remaining.get(name);
		if (!mapping) throw new CallableValidationError(`Missing field mapping for template placeholder ${name}.`);
		check(mapping);
		remaining.delete(name);
	}
	for (const field of remaining.values()) check(field);
	return mappings;
}

export const readEmailTemplateHtml = async (
	storagePath: string,
): Promise<string> => {
	const [buffer] = await admin
		.storage()
		.bucket()
		.file(storagePath)
		.download();
	return buffer.toString('utf-8');
};

export const writeEmailTemplateHtml = async (
	storagePath: string,
	html: string,
): Promise<void> => {
	await admin.storage().bucket().file(storagePath).save(html, {
		contentType: 'text/html; charset=utf-8',
		resumable: false,
	});
};

export const deleteEmailTemplateHtml = async (
	storagePath: string,
): Promise<void> => {
	await admin.storage().bucket().file(storagePath).delete();
};

export const listEmailTemplateSummaries = async (): Promise<
	EmailTemplateSummary[]
> => {
	const snapshot = await admin
		.firestore()
		.collection(COLLECTION_SCHEMA.emailTemplates)
		.get();

	if (!snapshot?.docs) {
		return [];
	}

	return snapshot.docs
		.map((doc) => doc.data() as EmailTemplateSummary)
		.sort((left, right) =>
			left.displayName.localeCompare(right.displayName),
		);
};

export const getEmailTemplateSummary = async (
	key: string,
): Promise<EmailTemplateSummary | undefined> => {
	const snapshot = await admin
		.firestore()
		.doc(getEmailTemplateDocPath(key))
		.get();

	if (!snapshot.exists) {
		return undefined;
	}

	return snapshot.data() as EmailTemplateSummary;
};

export const listEmailTemplateSummariesByDeliveryProfile = async (
	deliveryProfile: EmailTemplateDeliveryProfile,
): Promise<EmailTemplateSummary[]> => {
	const templates = await listEmailTemplateSummaries();

	return templates
		.filter((template) => template.deliveryProfile === deliveryProfile)
		.sort(newestPublicationFirst);
};

export const listEmailTemplateRevisions = async (
	key: string,
): Promise<EmailTemplateRevision[]> => {
	const snapshot = await admin
		.firestore()
		.collection(getEmailTemplateRevisionCollectionPath(key))
		.get();

	return snapshot.docs
		.map((doc) => doc.data() as EmailTemplateRevision)
		.sort((left, right) => right.revisionNumber - left.revisionNumber);
};

export const getEmailTemplateRevision = async (
	key: string,
	revisionId: string,
): Promise<EmailTemplateRevision | undefined> => {
	const snapshot = await admin
		.firestore()
		.doc(getEmailTemplateRevisionDocPath(key, revisionId))
		.get();

	if (!snapshot.exists) {
		return undefined;
	}

	return snapshot.data() as EmailTemplateRevision;
};

const ensureMetaCharset = (html: string): string => {
	if (/<meta\s+charset\s*=\s*["']?utf-8/i.test(html)) {
		return html;
	}

	if (/<head[^>]*>/i.test(html)) {
		return html.replace(/<head([^>]*)>/i, '<head$1><meta charset="utf-8">');
	}

	return `<meta charset="utf-8">${html}`;
};

const stripEditorWhitespace = (html: string): string =>
	html
		.replace(/\r\n|\n|\r|\t/gm, '')
		.replace(/>\s+</g, '><')
		.trim();

export const prepareEmailTemplateHtmlForSes = (html: string): string =>
	stripEditorWhitespace(ensureMetaCharset(html));

export const normalizeEmailLanguage = (value: unknown): CustomerLanguage => {
	if (value === undefined) return 'en';
	if (!isCustomerLanguage(value))
		throw new CallableValidationError('Language must be en or es.');
	return value;
};

export const resolvePublishedEmailTemplate = async (
	reference: EmailTemplateReferenceLike,
): Promise<ResolvedPublishedEmailTemplate> => {
	const key = reference.templateKey?.trim();
	if (!key)
		throw new Error('A published email template reference is required.');
	const requested = customerLanguageOrEnglish(reference.language);
	const candidates = isEmailTemplateDeliveryProfile(key)
		? await listEmailTemplateSummariesByDeliveryProfile(key)
		: [await getEmailTemplateSummary(key)].filter(
				(item): item is EmailTemplateSummary => !!item,
			);
	for (const language of requested === 'es'
		? (['es', 'en'] as const)
		: (['en'] as const)) {
		for (const summary of candidates) {
			if (
				!summary.publishedRevisionId ||
				customerLanguageOrEnglish(summary.language) !== language
			)
				continue;
			const revision = await getEmailTemplateRevision(
				summary.key,
				summary.publishedRevisionId,
			);
			if (!revision)
				throw new Error(
					`Published revision for template ${summary.key} is unavailable.`,
				);
			if (
				customerLanguageOrEnglish(revision.language) !== language ||
				revision.deliveryProfile !== summary.deliveryProfile
			) {
				throw new Error(
					'Published template language or delivery profile does not match.',
				);
			}
			return {
				templateName: summary.awsTemplateName,
				htmlStoragePath: revision.htmlStoragePath,
				templateSummary: {
					...summary,
					subjectPart: revision.subjectPart,
					fieldMappings: revision.fieldMappings,
					textPart: revision.textPart,
				},
				language,
				...(language !== requested
					? {
							fallbackReason:
								'No published Spanish template is available.',
						}
					: {}),
			};
		}
	}
	throw new Error(
		`Template ${key} does not have a published SES template available.`,
	);
};
