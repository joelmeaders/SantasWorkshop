import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
	isRegistrationReviewReason,
	type ReviewMutationResult,
	type Registration,
} from '../models';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { getRegistrationReviewDenylist } from '../utility/registration-review-denylist-access';
import {
	applyRegistrationReviewAuthDenylist,
	verifyRegistrationReviewAuthTarget,
	DenylistAuthTargetError,
} from '../utility/registration-review-denylist-auth';
import {
	requireCaseMember, requireReviewRevision, reviewAction, type ReviewActionInput,
} from '../utility/registration-review-actions';

export interface ReviewDenylistActionInput extends ReviewActionInput {
	action: 'blacklist' | 'unblacklist';
}

export interface ReviewDenylistActionResult extends Required<ReviewMutationResult> {
	action: 'blacklist' | 'unblacklist';
}
type Auth = Parameters<typeof applyRegistrationReviewAuthDenylist>[1];

export async function performRegistrationReviewDenylistAction(
	db: Firestore,
	auth: Auth,
	actorUid: string,
	input: ReviewDenylistActionInput,
	now: Date,
): Promise<ReviewDenylistActionResult> {
	const list = getRegistrationReviewDenylist(db);
	const { caseId, registrationId, action, mutationId, notification, expectedRevision, reason } = input;
	const operation = reviewAction(db, actorUid, input, now);
	const { caseRef, receiptRef, registrationRef, profileRef, staffRef, checkInRef, digest } = operation;
	const markerRef = db.collection('registrationReviewAuthOperations').doc(registrationId);
	const operationId = createHash('sha256').update(caseRef.path + '/' + mutationId).digest('hex');
	const isBlock = action === 'blacklist';
	const attemptId = randomUUID();
	const result: ReviewDenylistActionResult = {
		action,
		registrationId,
		notification: notification ? 'queued' : 'not-requested',
		authAccess: isBlock ? 'disabled-and-revoked' : 'requires-manual-review',
	};

	const [review, shopper] = await db.getAll(caseRef, registrationRef);
	requireCaseMember(review, registrationId);
	const email = String(shopper.get('emailAddress') ?? '').trim().toLowerCase();
	if (!email || (notification && email !== notification.recipient))
		throw new HttpsError('aborted', 'The shopper email changed.');
	const target = { uid: registrationId, email, actorUid };
	if (isBlock) {
		try {
			await verifyRegistrationReviewAuthTarget(target, auth);
		} catch (error: unknown) {
			if (error instanceof DenylistAuthTargetError) {
				throw new HttpsError(
					'failed-precondition',
					'The verified shopper account could not be confirmed.',
				);
			}
			throw new HttpsError(
				'unavailable',
				'Could not verify the shopper account. No change was made.',
			);
		}
	}

	const run = async (
		finishAuth: boolean,
	): Promise<'apply-auth' | ReviewDenylistActionResult> =>
		db.runTransaction(async (tx) => {
			const [caseDoc, receipt, current, profile, staff, checkIn, marker] = await tx.getAll(
				caseRef, receiptRef, registrationRef, profileRef, staffRef, checkInRef, markerRef,
			);
			requireCaseMember(caseDoc, registrationId);
			const data = current.data() as Registration | undefined;
			operation.requireShopper(staff, data);
			const cancellationId = data?.cancellationLogId;
			if (
				!profile.exists || !data || !cancellationId || !data.cancelledOn || data.registrationSubmittedOn ||
				data.programYear !== PROGRAM_YEAR || checkIn.exists || data.hasCheckedIn
			) {
				throw new HttpsError('failed-precondition', 'The shopper must have a current canceled registration.');
			}
			if (data.emailAddress?.trim().toLowerCase() !== email)
				throw new HttpsError('aborted', 'The shopper email changed.');
			await operation.cancellation(tx, cancellationId, 'The current cancellation could not be verified.');

			const [emailBlocked, uidBlocked] = await Promise.all([
				list.isEmailBlocked(email, tx), list.isUidBlocked(registrationId, tx),
			]);
			const state: unknown = marker.get('state');
			const sameOperation = marker.get('operationId') === operationId;
			const matches = marker.get('caseId') === caseId && marker.get('cancellationId') === cancellationId;
			const linked = matches && emailBlocked && uidBlocked;
			const active = emailBlocked || uidBlocked;
			if (receipt.exists) {
				operation.requireMatchingDigest(receipt);
				const unchanged = isBlock ? linked && state === 'confirmed' && sameOperation : !active;
				if (!unchanged) throw new HttpsError('aborted', 'The account block changed after that action.');
				return receipt.get('result') as ReviewDenylistActionResult;
			}
			// An old reason is valid only for the exact in-flight or failed block.
			const retry = isBlock && matches && sameOperation && marker.get('digest') === digest &&
				(state === 'failed' || (finishAuth && state === 'applying'));
			if (!isRegistrationReviewReason(action, reason) && !retry)
				throw new HttpsError('invalid-argument', 'Choose a valid reason for this action.');
			requireReviewRevision(current, expectedRevision);

			const binding = { caseId, cancellationId, actorUid, shopperUid: registrationId };
			const policy = { ...binding, email, operationId, reason };
			if (isBlock && !finishAuth) {
				if (state === 'applying') throw new HttpsError(
					'aborted', 'An account-disable attempt is still in progress. Do not retry until it has settled.',
				);
				if (active) {
					if (!linked || state !== 'failed')
						throw new HttpsError('failed-precondition', 'An email block is already active.');
					if (sameOperation) operation.requireMatchingDigest(marker);
				} else {
					const applied = await list.apply(tx, { ...policy, kind: 'block' });
					if (applied.replayed) throw new HttpsError(
						'aborted', 'That block operation was superseded. Review the account again.',
					);
				}
				tx.set(markerRef, { ...binding, operationId, digest, attemptId, state: 'applying', updatedAt: now });
				return 'apply-auth' as const;
			}
			if (finishAuth) {
				if (!linked || state !== 'applying' || marker.get('attemptId') !== attemptId)
					throw new HttpsError('aborted', 'The account block changed before completion.');
			} else {
				if (state === 'applying')
					throw new HttpsError('failed-precondition', 'An account-disable attempt is still in progress.');
				if (!linked || state !== 'confirmed')
					throw new HttpsError('failed-precondition', 'No active block is linked to this cancellation.');
				await list.apply(tx, { ...policy, kind: 'unblock' });
			}

			tx.update(markerRef, {
				state: isBlock ? 'confirmed' : 'cleared',
				operationId,
				updatedAt: now,
			});
			tx.update(registrationRef, { registrationReviewChangedOn: now });
			operation.record(tx, {
				result, registration: data, profile, delivery: { cancellationLogId: cancellationId, operationId },
			});
			return result;
		});

	const outcome = await run(false);
	if (outcome !== 'apply-auth') return outcome;
	try {
		await applyRegistrationReviewAuthDenylist(target, auth);
		return (await run(true)) as ReviewDenylistActionResult;
	} catch {
		// Keep policy in force. Only a settled attempt can be explicitly retried;
		// a crashed invocation remains applying, never silently re-enabled.
		const active = await db
			.runTransaction(async (tx): Promise<boolean> => {
				const [current, uidBlocked, emailBlocked] = await Promise.all([
					tx.get(markerRef),
					list.isUidBlocked(registrationId, tx),
					list.isEmailBlocked(email, tx),
				]);
				if (
					current.get('state') !== 'applying' ||
					current.get('attemptId') !== attemptId
				)
					return false;
				tx.update(markerRef, { state: 'failed', updatedAt: now });
				return uidBlocked && emailBlocked;
			})
			.catch(() => false);
		throw new HttpsError(
			'unavailable',
			active
				? 'The email block is active, but account disable could not be verified.'
				: 'The account block outcome could not be verified. Refresh the case.',
			active
				? { reviewActionState: 'block-active-auth-unverified' }
				: undefined,
		);
	}
}
