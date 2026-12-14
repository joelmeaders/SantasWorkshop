import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type {
	EmailTemplateRevision, EmailTemplateSummary, SaveEmailTemplateRevisionRequest, SaveEmailTemplateRevisionResponse,
} from '@santashop/models';
import admin from '../firebase-admin';
import {
	deleteEmailTemplateHtml, getEmailTemplateDocPath, getEmailTemplateRevisionCollectionPath,
	getEmailTemplateRevisionStoragePath, normalizeAwsTemplateName, normalizeEmailLanguage, writeEmailTemplateHtml,
} from '../utility/email-templates';
import {
	requireCallableData, requireOptionalTrimmedString, requireTrimmedString, withCallableValidation,
} from '../utility/callable-validation';
import { deliveryProfile, templateAdmin, templateContent, templateKey } from '../utility/email-template-requests';

function readDraft(input: unknown): SaveEmailTemplateRevisionRequest {
	return withCallableValidation(() => {
		const data = requireCallableData(input);
		const content = templateContent(data, deliveryProfile(data), 'save');
		return {
			...content,
			language: normalizeEmailLanguage(data['language']),
			seasonalReviewRequired: data['seasonalReviewRequired'] === true,
			seasonalDetailsReviewed: data['seasonalDetailsReviewed'] === true,
			key: templateKey(data),
			displayName: requireTrimmedString(data['displayName'], 'Display name'),
			awsTemplateName: normalizeAwsTemplateName(requireTrimmedString(data['awsTemplateName'], 'AWS template name')),
			description: requireOptionalTrimmedString(data['description'], 'Description'),
			notes: requireOptionalTrimmedString(data['notes'], 'Notes'),
			createOnly: data['createOnly'] === true,
		};
	});
}

function checkExisting(existing: EmailTemplateSummary, draft: SaveEmailTemplateRevisionRequest): void {
	if (draft.createOnly) {
		throw new HttpsError('already-exists', 'Choose a new template key for this imported draft.');
	}
	if (normalizeEmailLanguage(existing.language) !== draft.language || existing.deliveryProfile !== draft.deliveryProfile) {
		throw new HttpsError('invalid-argument', 'Existing templates must keep their language and delivery profile.');
	}
	if (existing.seasonalReviewRequired && !draft.seasonalReviewRequired) {
		throw new HttpsError('invalid-argument', 'Seasonal review cannot be removed.');
	}
	if (existing.awsTemplateName && existing.awsTemplateName !== draft.awsTemplateName) {
		throw new HttpsError('invalid-argument',
			'Existing templates must keep the same AWS SES template name. Create a new template record if you need a different SES name.',
		);
	}
}

function nameConflict(): HttpsError {
	return new HttpsError('already-exists', 'That SES name belongs to another template.');
}

export default async function callableSaveEmailTemplateRevision(
	request: CallableRequest<SaveEmailTemplateRevisionRequest>,
): Promise<SaveEmailTemplateRevisionResponse> {
	const { uid, token } = templateAdmin(request, 'save');
	const draft = readDraft(request.data);
	const { key, awsTemplateName, displayName, html, description, notes } = draft;
	const db = admin.firestore();
	const templateRef = db.doc(getEmailTemplateDocPath(key));
	const revisionRef = db.collection(getEmailTemplateRevisionCollectionPath(key)).doc();
	const storagePath = getEmailTemplateRevisionStoragePath(key, revisionRef.id);
	try {
		await writeEmailTemplateHtml(storagePath, html);
		const matches = await db.collection('emailTemplates').where('awsTemplateName', '==', awsTemplateName).get();
		if (matches.docs.some((doc) => doc.id !== key)) throw nameConflict();

		const now = new Date();
		// Reserve the SES name atomically, including concurrent draft creation.
		const nameRef = db.doc('emailTemplateNames/' + awsTemplateName);
		const result = await db.runTransaction(async (transaction) => {
			const snapshot = await transaction.get(templateRef);
			const name = await transaction.get(nameRef);
			if (name.exists && name.data()?.['templateKey'] !== key) throw nameConflict();
			const previous = snapshot.exists ? snapshot.data() as EmailTemplateSummary : undefined;
			if (previous) checkExisting(previous, draft);

			const revisionNumber = Math.max(previous?.currentRevisionNumber ?? 0, previous?.publishedRevisionNumber ?? 0) + 1;
			const content = {
				language: draft.language, deliveryProfile: draft.deliveryProfile,
				subjectPart: draft.subjectPart, textPart: draft.textPart, fieldMappings: draft.fieldMappings,
				seasonalReviewRequired: draft.seasonalReviewRequired,
				seasonalDetailsReviewed: draft.seasonalDetailsReviewed,
			};
			const revision: EmailTemplateRevision = {
				...content,
				id: revisionRef.id, templateKey: key, revisionNumber,
				htmlStoragePath: storagePath, htmlFileName: `${key}-revision-${revisionNumber}.html`,
				...(notes ? { notes } : {}),
				createdOn: now, createdByUid: uid,
				...(typeof token.email === 'string' && token.email ? { createdByEmail: token.email } : {}),
				publishedOn: false,
			};
			const template: EmailTemplateSummary = {
				...content,
				key, displayName, awsTemplateName,
				...(description ? { description } : {}),
				currentRevisionId: revision.id, currentRevisionNumber: revisionNumber,
				...(previous?.publishedRevisionId ? {
					publishedRevisionId: previous.publishedRevisionId,
					publishedRevisionNumber: previous.publishedRevisionNumber,
					publishedOn: previous.publishedOn,
				} : {}),
				createdOn: previous?.createdOn ?? now, updatedOn: now,
			};
			transaction.set(nameRef, { templateKey: key });
			transaction.set(revisionRef, revision);
			transaction.set(templateRef, template);
			return { revision, template };
		});
		return { ...result, html };
	} catch (error) {
		await deleteEmailTemplateHtml(storagePath).catch(() => undefined);
		if (error instanceof HttpsError) throw error;
		throw new HttpsError('internal', 'Failed to save the email template revision.',
			error instanceof Error ? error.message : String(error));
	}
}
