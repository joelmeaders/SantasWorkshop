import {
	CreateTemplateCommand,
	SESClient,
	UpdateTemplateCommand,
} from '@aws-sdk/client-ses';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type {
	EmailTemplateRevision,
	EmailTemplateSummary,
	PublishEmailTemplateRequest,
	PublishEmailTemplateResponse,
} from '@santashop/models';
import admin from '../firebase-admin';
import {
	templateRef, templateRevisions, normalizeEmailTemplateDeliveryProfile,
	normalizeEmailLanguage, prepareEmailTemplateHtmlForSes, readEmailTemplateHtml, validateEmailTemplateFieldMappings,
} from '../utility/email-templates';
import { sesConfig } from '../utility/email-transport';
import { normalizeEmailAppLinks } from '../utility/email-links';
import { isEmailSink } from '../../../scripts/load/functions/email-isolation';
import { withCallableValidation } from '../utility/callable-validation';
import { requestedRevision } from '../utility/email-template-requests';

// Publishing templates is separate from sending mail and retains the SDK's retry policy.
let sesClient: SESClient | undefined;
const getSesClient = (): SESClient => (sesClient ??= new SESClient(sesConfig()));

const upsertSesTemplate = async (
	template: EmailTemplateSummary,
	revision: EmailTemplateRevision,
	html: string,
): Promise<void> => {
	// Publishing remains a local Firestore/Storage operation in the isolated test project.
	if (isEmailSink()) return;
	const templateInput = {
		Template: {
			TemplateName: template.awsTemplateName,
			SubjectPart: revision.subjectPart,
			HtmlPart: html,
			TextPart: normalizeEmailAppLinks(
				revision.textPart ?? '',
				'{{registrationUrl}}',
			),
		},
	};

	try {
		await getSesClient().send(new UpdateTemplateCommand(templateInput));
	} catch (error) {
		const isMissingTemplate =
			error instanceof Error &&
			error.name === 'TemplateDoesNotExistException';
		if (!isMissingTemplate) {
			throw error;
		}

		await getSesClient().send(new CreateTemplateCommand(templateInput));
	}
};

export default async function callablePublishEmailTemplate(
	request: CallableRequest<PublishEmailTemplateRequest>,
): Promise<PublishEmailTemplateResponse> {
	const { key, template, revision } = await requestedRevision(request, 'publish');
	const profile = withCallableValidation(() => normalizeEmailTemplateDeliveryProfile(revision.deliveryProfile));
	if (
		normalizeEmailLanguage(revision.language) !==
			normalizeEmailLanguage(template.language) ||
		revision.deliveryProfile !== template.deliveryProfile
	) {
		throw new HttpsError(
			'failed-precondition',
			'Revision language and delivery profile must match the template.',
		);
	}
	if (
		(template.seasonalReviewRequired || revision.seasonalReviewRequired) &&
		!revision.seasonalDetailsReviewed
	) {
		throw new HttpsError(
			'failed-precondition',
			'Review and confirm the 2026 venue and opening details before publishing this revision.',
		);
	}
	const html = await readEmailTemplateHtml(revision.htmlStoragePath);
	const content = html + (revision.textPart ?? '');
	withCallableValidation(() => validateEmailTemplateFieldMappings(profile, revision.subjectPart, content, revision.fieldMappings));
	if (
		/CONFIRM 2026 DETAILS BEFORE PUBLISHING|CONFIRMAR LOS DATOS DE 2026 ANTES DE PUBLICAR|TO BE CONFIRMED|POR CONFIRMAR/.test(
			content,
		)
	)
		throw new HttpsError(
			'failed-precondition',
			'Replace the unconfirmed seasonal draft notes before publishing.',
		);
	const renderedHtml = normalizeEmailAppLinks(
		prepareEmailTemplateHtmlForSes(html),
		'{{registrationUrl}}',
	);

	try {
		await upsertSesTemplate(template, revision, renderedHtml);
	} catch (error) {
		throw new HttpsError(
			'internal',
			'Failed to publish the SES template.',
			error instanceof Error ? error.message : String(error),
		);
	}

	const publishedOn = new Date();
	const publication = {
		publishedRevisionId: revision.id, publishedRevisionNumber: revision.revisionNumber,
		publishedOn, updatedOn: publishedOn,
	};
	// SES can take longer than another editor's save. Change only the publication fields.
	const ref = templateRef(key);
	const selected = templateRevisions(key).doc(revision.id);
	const published = await admin.firestore().runTransaction(async (transaction) => {
		const current = (await transaction.get(ref)).data() as EmailTemplateSummary | undefined;
		if (!current || current.awsTemplateName !== template.awsTemplateName || !(await transaction.get(selected)).exists) {
			throw new HttpsError('failed-precondition', 'The template or revision was removed during publication.');
		}
		transaction.update(ref, publication);
		transaction.update(selected, { publishedOn });
		return { ...current, ...publication };
	});
	return { template: published, revision: { ...revision, publishedOn }, renderedHtml };
}
