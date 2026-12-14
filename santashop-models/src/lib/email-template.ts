import type { CustomerLanguage } from './language';
export const EMAIL_TEMPLATE_KEYS = {
	waitingListCapacity: 'waiting-list-capacity',
	registrationConfirmation: 'registration-confirmation',
	eventReminder: 'event-reminder',
	registrationCancellation: 'registration-cancellation',
} as const;

export type BuiltInEmailTemplateKey =
	(typeof EMAIL_TEMPLATE_KEYS)[keyof typeof EMAIL_TEMPLATE_KEYS];

export const EMAIL_TEMPLATE_DELIVERY_PROFILES = EMAIL_TEMPLATE_KEYS;
export type EmailTemplateDeliveryProfile = BuiltInEmailTemplateKey;

const ticketFields = ['registrationUrl', 'firstName', 'eventName', 'qrCodeUrl', 'code', 'dateTime'] as const;
export const EMAIL_TEMPLATE_RUNTIME_FIELDS: Readonly<Record<EmailTemplateDeliveryProfile, readonly string[]>> = {
	[EMAIL_TEMPLATE_KEYS.waitingListCapacity]: ['firstName', 'eventName', 'registrationUrl', 'waitingListUrl'],
	[EMAIL_TEMPLATE_KEYS.registrationCancellation]: ['registrationUrl', 'firstName', 'eventName', 'dateTime'],
	[EMAIL_TEMPLATE_KEYS.registrationConfirmation]: ticketFields,
	[EMAIL_TEMPLATE_KEYS.eventReminder]: ticketFields,
};

export const TEMPLATE_KEY_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const AWS_TEMPLATE_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function isEmailTemplateDeliveryProfile(value: string): value is EmailTemplateDeliveryProfile {
	return Object.hasOwn(EMAIL_TEMPLATE_RUNTIME_FIELDS, value);
}

export interface EmailTemplateFieldDefinition {
	name: string;
	mapping: string;
	sampleValue: string;
	description?: string;
}

export interface EmailTemplateContent {
	language?: CustomerLanguage;
	textPart?: string;
	seasonalReviewRequired?: boolean;
	seasonalDetailsReviewed?: boolean;
	deliveryProfile: EmailTemplateDeliveryProfile;
	subjectPart: string;
	fieldMappings: EmailTemplateFieldDefinition[];
}

export interface EmailTemplateSummary extends EmailTemplateContent {
	key: string;
	displayName: string;
	description?: string;
	awsTemplateName: string;
	currentRevisionId?: string;
	currentRevisionNumber?: number;
	publishedRevisionId?: string;
	publishedRevisionNumber?: number;
	publishedOn?: false | Date;
	createdOn: Date;
	updatedOn: Date;
}

export interface EmailTemplateRevision extends EmailTemplateContent {
	id: string;
	templateKey: string;
	revisionNumber: number;
	htmlStoragePath: string;
	htmlFileName: string;
	notes?: string;
	createdOn: Date;
	createdByUid?: string;
	createdByEmail?: string;
	publishedOn?: false | Date;
}

export interface EmailTemplateDetail {
	template: EmailTemplateSummary;
	revisions: EmailTemplateRevision[];
	currentHtml?: string;
}

export interface GetEmailTemplateRequest {
	key: string;
}

export interface GetEmailTemplateRevisionRequest {
	key: string;
	revisionId: string;
}

export interface GetEmailTemplateRevisionResponse {
	template: EmailTemplateSummary;
	revision: EmailTemplateRevision;
	html: string;
}

export interface SaveEmailTemplateRevisionRequest extends EmailTemplateContent {
	createOnly?: boolean;
	key: string;
	displayName: string;
	description?: string;
	awsTemplateName: string;
	html: string;
	notes?: string;
}

export type SaveEmailTemplateRevisionResponse = GetEmailTemplateRevisionResponse;

export interface DeleteEmailTemplateRequest {
	key: string;
}

export interface PublishEmailTemplateRequest {
	key: string;
	revisionId?: string;
}

export interface PublishEmailTemplateResponse {
	template: EmailTemplateSummary;
	revision: EmailTemplateRevision;
	renderedHtml: string;
}

export interface SendTestEmailTemplateRequest extends EmailTemplateContent {
	recipientEmail: string;
	html: string;
}

export interface SendTestEmailTemplateResponse {
	recipientEmail: string;
	renderedSubject: string;
	renderedHtml: string;
}

export interface EmailTemplatePackage {
	format: 'santashop-email-template';
	version: 1;
	template: SaveEmailTemplateRevisionRequest;
}

// Delivery reads Firestore timestamps. The staff client can receive either serialized timestamp format.
function publicationTime(template: EmailTemplateSummary): number {
	const value: unknown = template.publishedOn || template.updatedOn;
	if (value && typeof value === 'object') {
		if ('toDate' in value && typeof value.toDate === 'function') return value.toDate().getTime();
		const timestamp = value as Record<string, unknown>;
		for (const prefix of ['_', '']) {
			const seconds = timestamp[prefix + 'seconds'];
			if (typeof seconds === 'number') {
				const nanos = Number(timestamp[prefix + 'nanoseconds'] ?? 0);
				return seconds * 1000 + Math.floor(nanos / 1_000_000);
			}
		}
	}
	return new Date(value as Date | string).getTime();
}

export function newestPublicationFirst(left: EmailTemplateSummary, right: EmailTemplateSummary): number {
	return publicationTime(right) - publicationTime(left) || left.key.localeCompare(right.key);
}
