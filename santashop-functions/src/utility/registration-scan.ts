import { createHash } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import type { DocumentSnapshot } from 'firebase-admin/firestore';
import admin from '../firebase-admin';
import {
	COLLECTION_SCHEMA, type BlockedScanDisposition, type CheckIn, type Registration,
	type RegistrationCancellation, type RegistrationScanAttempt, type RegistrationScanRiskSummary,
	type ResolveRegistrationScanRequest, type ResolveRegistrationScanResult, type ScanInputMethod,
} from '../models';
import { PROGRAM_YEAR } from './runtime-config';
import { assertShopperCanCheckIn } from './checkin-review-status';

export const ACCIDENTAL_RESCAN_THRESHOLD_MS = 5 * 60 * 1000;

export const classifyDuplicateScan = (priorEventOn: Date, now: Date): 'duplicate-accidental' | 'duplicate-risk' =>
	now.getTime() - priorEventOn.getTime() <= ACCIDENTAL_RESCAN_THRESHOLD_MS
		? 'duplicate-accidental'
		: 'duplicate-risk';

export const fingerprintRegistrationCode = (code: string): string =>
	createHash('sha256').update(code).digest('hex');

const dateFromValue = (value: unknown): Date | undefined => {
	if (value instanceof Date) return value;
	if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function')
		return value.toDate() as Date;
	return undefined;
};

const { registrations, cancellations, checkins, registrationScanAttempts, registrationScanRiskSummaries } =
	COLLECTION_SCHEMA;

const snapshotData = <T>(snapshot: DocumentSnapshot): T => ({ id: snapshot.id, ...snapshot.data() }) as T;

async function read<T>(collection: string, id: string): Promise<T | undefined> {
	const snapshot = await admin.firestore().doc(`${collection}/${id}`).get();
	return snapshot.exists ? snapshotData<T>(snapshot) : undefined;
}

async function findCode(
	collection: typeof registrations | typeof cancellations, code: string,
): Promise<DocumentSnapshot | undefined> {
	const field = collection === registrations ? 'qrcode' : 'supersededConfirmationCode';
	const matches = await admin.firestore().collection(collection).where(field, '==', code).limit(2).get();
	if (matches.size > 1)
		throw new HttpsError('failed-precondition', `Multiple ${collection} use this confirmation code.`);
	return matches.docs[0];
}

interface Scan extends ResolveRegistrationScanRequest {
	scannerUid: string;
	now: Date;
}

async function recordAttempt(
	registration: Registration, attempt: RegistrationScanAttempt, originalCheckInOn?: Date,
): Promise<string> {
	const db = admin.firestore();
	const ref = db.collection(registrationScanAttempts).doc();
	const { outcome, customerId, programYear, scannedOn } = attempt;
	if (outcome === 'duplicate-accidental') {
		await ref.create(attempt);
		return ref.id;
	}

	const summaryRef = db.doc(`${registrationScanRiskSummaries}/${programYear}_${customerId}`);
	await db.runTransaction(async (transaction) => {
		const previous = (await transaction.get(summaryRef)).data() as RegistrationScanRiskSummary | undefined;
		const summary: RegistrationScanRiskSummary = {
			customerId, programYear,
			firstName: registration.firstName ?? '',
			lastName: registration.lastName ?? '',
			emailAddress: registration.emailAddress ?? '',
			accidentalAttemptCount: previous?.accidentalAttemptCount ?? 0,
			lateDuplicateAttemptCount: (previous?.lateDuplicateAttemptCount ?? 0) + Number(outcome === 'duplicate-risk'),
			cancelledCodeAttemptCount: (previous?.cancelledCodeAttemptCount ?? 0) + Number(outcome === 'cancelled'),
			totalRiskAttemptCount: (previous?.totalRiskAttemptCount ?? 0) + 1,
			firstRiskOn: dateFromValue(previous?.firstRiskOn) ?? scannedOn,
			latestRiskOn: scannedOn,
			latestOutcome: outcome,
			...(originalCheckInOn ? { originalCheckInOn } : {}),
		};
		transaction.create(ref, attempt);
		transaction.set(summaryRef, summary);
	});
	return ref.id;
}

async function blocked(
	{ code, scannerUid, inputMethod, now }: Scan, registration: Registration,
	outcome: BlockedScanDisposition, priorEventOn: Date, priorCheckIn?: CheckIn, cancellation?: RegistrationCancellation,
): Promise<ResolveRegistrationScanResult> {
	const customerId = registration.uid;
	if (!customerId) throw new HttpsError('internal', 'Registration customer ID is unavailable.');

	const attempt: RegistrationScanAttempt = {
		customerId, scannerUid, inputMethod, outcome, priorEventOn,
		scannedOn: now,
		programYear: PROGRAM_YEAR,
		elapsedSeconds: Math.max(0, Math.floor((now.getTime() - priorEventOn.getTime()) / 1000)),
		codeFingerprint: fingerprintRegistrationCode(code),
		codeSuffix: code.slice(-4),
	};
	const checkedInOn = outcome === 'cancelled' ? dateFromValue(priorCheckIn?.checkInDateTime) : priorEventOn;
	const id = await recordAttempt(registration, attempt, checkedInOn);
	return {
		disposition: outcome, registration, attempt: { id, ...attempt },
		...(priorCheckIn ? { priorCheckIn } : {}),
		...(cancellation ? { cancellation } : {}),
	};
}

async function resolveSupersededCode(scan: Scan): Promise<ResolveRegistrationScanResult> {
	const match = await findCode(cancellations, scan.code);
	const cancellation = match && snapshotData<RegistrationCancellation>(match);
	if (cancellation?.programYear !== PROGRAM_YEAR) return { disposition: 'not-found' };

	const registration = await read<Registration>(registrations, cancellation.uid);
	if (!registration) throw new HttpsError('internal', 'Cancelled registration record is unavailable.');
	registration.uid = cancellation.uid;
	const cancelledOn = dateFromValue(cancellation.cancelledOn);
	if (!cancelledOn) throw new HttpsError('internal', 'Cancellation time is unavailable.');
	const priorCheckIn = await read<CheckIn>(checkins, cancellation.uid);
	return blocked(scan, registration, 'cancelled', cancelledOn, priorCheckIn, cancellation);
}

export async function resolveRegistrationCode(
	code: string, inputMethod: ScanInputMethod, scannerUid: string, now = new Date(),
): Promise<ResolveRegistrationScanResult> {
	const scan = { code, inputMethod, scannerUid, now };
	const match = await findCode(registrations, code);
	if (!match) return resolveSupersededCode(scan);

	const registration = snapshotData<Registration>(match);
	registration.uid ??= match.id;
	const customerId = registration.uid;
	if (!registration.registrationSubmittedOn) {
		const cancelledOn = dateFromValue(registration.cancelledOn);
		if (!cancelledOn) return { disposition: 'incomplete', customerId };
		const logId = registration.cancellationLogId;
		const cancellation = logId ? await read<RegistrationCancellation>(cancellations, logId) : undefined;
		return blocked(scan, registration, 'cancelled', cancelledOn, undefined, cancellation);
	}

	await assertShopperCanCheckIn(admin.firestore(), customerId);
	const priorCheckIn = await read<CheckIn>(checkins, customerId);
	if (!priorCheckIn) return { disposition: 'eligible', registration };
	const checkInOn = dateFromValue(priorCheckIn.checkInDateTime);
	if (!checkInOn) throw new HttpsError('internal', 'Prior check-in time is unavailable.');
	return blocked(scan, registration, classifyDuplicateScan(checkInOn, now), checkInOn, priorCheckIn);
}

export async function recordCheckInRaceAttempt(
	registration: Registration, scannerUid: string, inputMethod: ScanInputMethod, now = new Date(),
): Promise<ResolveRegistrationScanResult> {
	if (!registration.qrcode) throw new HttpsError('failed-precondition', 'Confirmation code is unavailable.');
	return resolveRegistrationCode(registration.qrcode, inputMethod, scannerUid, now);
}

export async function recordCheckInCreateConflictAttempt(
	customerId: string, scannerUid: string, inputMethod: ScanInputMethod, now = new Date(),
): Promise<ResolveRegistrationScanResult | undefined> {
	const [registration, checkIn] = await Promise.all([
		read<Registration>(registrations, customerId),
		read<CheckIn>(checkins, customerId),
	]);
	if (!registration || !checkIn) return undefined;
	return recordCheckInRaceAttempt(registration, scannerUid, inputMethod, now);
}
