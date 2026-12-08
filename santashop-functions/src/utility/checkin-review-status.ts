import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { COLLECTION_SCHEMA, type Registration } from '../models';

export async function assertShopperCanCheckIn(
	db: Firestore,
	uid: string,
	transaction?: Transaction,
): Promise<void> {
	const ref = db.doc(`${COLLECTION_SCHEMA.shopperAccess}/${uid}`);
	const snapshot = await (transaction ? transaction.get(ref) : ref.get());
	if (snapshot.data()?.['disabled'] === true) {
		throw new HttpsError(
			'failed-precondition',
			'There is an issue with this account. Do not issue tickets or coupons. Contact a supervisor or DSCS board member.',
		);
	}
}

export async function assertRegistrationNotReviewCanceled(
	db: Firestore,
	registration: Registration,
	transaction: Transaction,
): Promise<void> {
	if (!registration.cancelledOn || !registration.cancellationLogId) return;
	const ref = db.doc(
		`${COLLECTION_SCHEMA.cancellations}/${registration.cancellationLogId}`,
	);
	const cancellation = (await transaction.get(ref)).data();
	// Review cancellations before this release have originalSubmittedOn; ordinary cancellations do not.
	if (
		cancellation?.['source'] === 'registration-review' ||
		cancellation?.['originalSubmittedOn']
	) {
		throw new HttpsError(
			'failed-precondition',
			'This registration was canceled because the children are registered under a different account. Do not issue tickets or coupons. Contact a supervisor or DSCS board member.',
		);
	}
}
