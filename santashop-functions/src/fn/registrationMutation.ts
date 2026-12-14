import type { DocumentData, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import { COLLECTION_SCHEMA, type Registration } from '../models';
import { requireAuthenticatedUid } from '../utility/callable-validation';
import { createMutationPublicParametersReader } from '../utility/public-parameters';
import {
	getStoredMutationResult, MUTATION_RECEIPTS_SUBCOLLECTION, requireMutationId, requireObject,
	type MutationReceipt,
} from './registrationMutationSupport';

type Mutation = {
	uid: string;
	mutationId: string;
	relatedRef?: DocumentReference;
} & (
	| { operation: 'setWaitingListMembership'; signature: string }
	| {
		operation: 'saveDraftChild' | 'deleteDraftChild' | 'setDraftAppointment'
			| 'completeRegistration' | 'changeRegistrationDateTime' | 'undoRegistration';
		signature?: never;
	}
);

interface MutationContext {
	transaction: Transaction;
	ref: DocumentReference;
	registration?: Registration;
	related?: DocumentData;
	readParameters: ReturnType<typeof createMutationPublicParametersReader>;
}

export function mutationRequest(
	request: CallableRequest<unknown>, ...fields: string[]
): { uid: string; data: Record<string, unknown>; mutationId: string } {
	const uid = requireAuthenticatedUid(request);
	const data = requireObject(request.data, ['mutationId', ...fields]);
	return { uid, data, mutationId: requireMutationId(data['mutationId']) };
}

export function registrationTarget(
	actorUid: string, requested: unknown, isAdmin: boolean, action: 'cancel' | 'change',
): string {
	if (requested === undefined) return actorUid;
	if (typeof requested !== 'string' || !requested.trim()) {
		throw new HttpsError('invalid-argument', 'Registration UID is invalid.');
	}
	if (!isAdmin) {
		throw new HttpsError('permission-denied', `Only staff can ${action} another registration.`);
	}
	return requested;
}

// Firestore may retry the callback. Only commit the receipt together with its writes.
// Completed requests stay replayable even after settings or eligibility change.
export async function mutateRegistration(
	{ uid, mutationId, operation, signature, relatedRef }: Mutation,
	apply: (context: MutationContext) => Promise<Date>,
): Promise<true> {
	const db = admin.firestore();
	const ref = db.doc(`${COLLECTION_SCHEMA.registrations}/${uid}`);
	const receiptRef = ref.collection(MUTATION_RECEIPTS_SUBCOLLECTION).doc(mutationId);
	const readParameters = createMutationPublicParametersReader();
	await db.runTransaction(async (transaction) => {
		const [snapshot, related, receipt] = await Promise.all([
			transaction.get(ref),
			relatedRef && transaction.get(relatedRef),
			transaction.get(receiptRef),
		]);
		const previous = receipt.exists ? receipt.data() as MutationReceipt : undefined;
		if (getStoredMutationResult(previous, operation, signature)) return;
		const completedOn = await apply({
			transaction, ref, readParameters,
			registration: snapshot.data() as Registration | undefined,
			related: related?.data(),
		});
		transaction.create(receiptRef, {
			operation, result: true, completedOn, ...(signature === undefined ? {} : { signature }),
		} satisfies MutationReceipt);
	});
	return true;
}
