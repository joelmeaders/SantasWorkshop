import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { DeleteEmailTemplateRequest } from '@santashop/models';
import admin from '../firebase-admin';
import { deleteEmailTemplateHtml, templateRef, templateRevisions, templateNameRef } from '../utility/email-templates';
import { requestedTemplateKey } from '../utility/email-template-requests';

export default async function callableDeleteEmailTemplate(
	request: CallableRequest<DeleteEmailTemplateRequest>,
): Promise<void> {
	const key = requestedTemplateKey(request);
	const ref = templateRef(key);
	const template = await ref.get();
	if (!template.exists) throw new HttpsError('not-found', 'Email template not found.');

	// A concurrent save or publish changes the parent. Reject the whole delete if it did.
	const { docs } = await templateRevisions(key).get();
	const batch = admin.firestore().batch();
	for (const revision of docs) batch.delete(revision.ref);
	batch.delete(ref, { lastUpdateTime: template.updateTime });
	const name = template.data()?.['awsTemplateName'];
	if (typeof name === 'string') {
		const reservation = templateNameRef(name);
		const owner = await reservation.get();
		if (owner.data()?.['templateKey'] === key) batch.delete(reservation, { lastUpdateTime: owner.updateTime });
	}
	await batch.commit();

	// These files belong to unique revision IDs. Never remove a draft still referenced in Firestore.
	await Promise.allSettled(docs.map((revision) => {
		const path = revision.data()['htmlStoragePath'];
		return typeof path === 'string' && path ? deleteEmailTemplateHtml(path) : undefined;
	}));
}
