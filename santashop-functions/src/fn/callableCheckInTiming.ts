import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { CheckInTimingSnapshot } from '@santashop/models';
import admin from '../firebase-admin';
import { isAdminToken } from '../utility/capabilities';
import { getStatsDocumentId, PROGRAM_YEAR } from '../utility/runtime-config';

export default async function callableCheckInTiming(
	request: CallableRequest<{ year: number }>,
): Promise<CheckInTimingSnapshot | null> {
	if (!isAdminToken(request.auth?.token)) {
		throw new HttpsError(
			'permission-denied',
			'Administrator access is required.',
		);
	}
	if (request.data?.year !== PROGRAM_YEAR) {
		throw new HttpsError(
			'invalid-argument',
			'Only the current program year is available.',
		);
	}
	const stats = await admin
		.firestore()
		.collection('stats')
		.doc(getStatsDocumentId('registration'))
		.get();
	return (
		(stats.get('checkInTiming') as CheckInTimingSnapshot | undefined) ??
		null
	);
}
