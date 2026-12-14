import type { CustomerLanguage } from './language';
export const EMAIL_TEMPLATE_KEYS = {
	waitingListCapacity: 'waiting-list-capacity',
	registrationConfirmation: 'registration-confirmation',
	eventReminder: 'event-reminder',
	registrationCancellation: 'registration-cancellation',
} as const;

export type BuiltInEmailTemplateKey =
	(typeof EMAIL_TEMPLATE_KEYS)[keyof typeof EMAIL_TEMPLATE_KEYS];

export const EMAIL_TEMPLATE_DELIVERY_PROFILES = {
	waitingListCapacity: EMAIL_TEMPLATE_KEYS.waitingListCapacity,
	registrationConfirmation: EMAIL_TEMPLATE_KEYS.registrationConfirmation,
	eventReminder: EMAIL_TEMPLATE_KEYS.eventReminder,
	registrationCancellation: EMAIL_TEMPLATE_KEYS.registrationCancellation,
} as const;

export type EmailTemplateDeliveryProfile =
	(typeof EMAIL_TEMPLATE_DELIVERY_PROFILES)[keyof typeof EMAIL_TEMPLATE_DELIVERY_PROFILES];

export const EMAIL_TEMPLATE_RUNTIME_FIELDS: Readonly<
	Record<EmailTemplateDeliveryProfile, readonly string[]>
> = {
	[EMAIL_TEMPLATE_DELIVERY_PROFILES.waitingListCapacity]: [
		'firstName',
		'eventName',
		'registrationUrl',
		'waitingListUrl',
	],
	[EMAIL_TEMPLATE_DELIVERY_PROFILES.registrationCancellation]: [
		'registrationUrl',
		'firstName',
		'eventName',
		'dateTime',
	],
	[EMAIL_TEMPLATE_DELIVERY_PROFILES.registrationConfirmation]: [
		'registrationUrl',
		'firstName',
		'eventName',
		'qrCodeUrl',
		'code',
		'dateTime',
	],
	[EMAIL_TEMPLATE_DELIVERY_PROFILES.eventReminder]: [
		'registrationUrl',
		'firstName',
		'eventName',
		'qrCodeUrl',
		'code',
		'dateTime',
	],
} as const;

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
