import { cancellationDocuments, searchIndex } from '../utility/registration-documents';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import type { App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import {
	COLLECTION_SCHEMA,
	type ReviewMutationResult as ReviewActionResult,
	isRegistrationReviewChildAction,
	isRegistrationReviewReason,
	type Child,
	type Registration,
} from '../models';
import { requireRegistrationReviewRequestAccess } from './registrationReviewAccess';
import {
	performRegistrationReviewDenylistAction,
	type ReviewDenylistActionResult,
} from './registrationReviewDenylistAction';
import {
	canonicalizeChild,
	requireMutationId,
	requireObject,
	requireOnlyKeys,
} from './registrationMutationSupport';
import { normalizeDateTime } from '../utility/date-time-format';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { generateId } from '../utility/id-generation';
import {
	createQrCodeStoragePath,
	ensureSignupQrCode,
} from '../utility/qrcodes';
import { reviewEmailActions, type ReviewEmailAction } from '../utility/registration-review-email';
import {
	requireCaseMember, requireReviewRevision, reviewAction, type ReviewActionInput, type ReviewAudit, type ReviewDelivery,
} from '../utility/registration-review-actions';

export { registrationReviewRevision } from '../utility/registration-review-actions';

interface ReviewQrIntent {
	qrIntent: true;
	code: string;
	path: string;
}

const invalid = (message: string): never => {
	throw new HttpsError('invalid-argument', message);
};
const blocked = (message: string): never => {
	throw new HttpsError('failed-precondition', message);
};

const bounded = (
	value: unknown,
	max: number,
	label: string,
	required = true,
): string => {
	if (typeof value !== 'string') return invalid(label + ' is required.');
	const trimmed = value.trim();
	if (trimmed.length > max || (required && !trimmed))
		return invalid(label + ' is invalid.');
	return trimmed;
};

const parseInput = (input: unknown): ReviewActionInput => {
	const data = requireObject(input);
	requireOnlyKeys(data, [
		'caseId', 'registrationId', 'expectedRevision', 'mutationId', 'action', 'reason', 'notification', 'childIndex', 'child',
	]);
	const caseId = bounded(data['caseId'], 64, 'Case ID');
	if (!/^[a-f0-9]{64}$/u.test(caseId)) return invalid('Invalid case ID.');
	const registrationId = bounded(data['registrationId'], 128, 'Registration reference');
	if (!/^[A-Za-z0-9_-]+$/u.test(registrationId))
		return invalid('Invalid registration reference.');
	const expectedRevision = bounded(data['expectedRevision'], 28, 'Registration revision');
	if (!/^\d{1,12}:\d{1,9}$/u.test(expectedRevision))
		return invalid('Invalid registration revision.');
	const action = data['action'] as ReviewEmailAction;
	if (!reviewEmailActions.includes(action))
		return invalid('Choose a valid action.');
	const note = data['notification'] === undefined ? null : requireObject(data['notification']);
	if (note) requireOnlyKeys(note, ['recipient', 'customMessage']);
	const notification = note ? {
		recipient: bounded(note['recipient'], 254, 'Notification recipient').toLowerCase(),
		customMessage: bounded(note['customMessage'] ?? '', 2_000, 'Custom message', false),
	} : null;
	if (action === 'contact' && !notification) return invalid('Contact shopper requires an email.');
	const childIndex = data['childIndex'];
	const validIndex = typeof childIndex === 'number' && Number.isSafeInteger(childIndex) && childIndex >= 0;
	if (isRegistrationReviewChildAction(action) ? !validIndex : childIndex !== undefined) {
		return invalid('Choose an existing child.');
	}
	const rawChild = data['child'];
	const child = action === 'editChild' ? requireObject(rawChild) : null;
	if (child) requireOnlyKeys(child, ['firstName', 'lastName', 'birthDate']);
	if (!child && rawChild !== undefined)
		return invalid('Unexpected child details.');
	return {
		caseId, registrationId, expectedRevision, action, notification,
		mutationId: requireMutationId(data['mutationId']),
		reason: bounded(data['reason'] ?? '', 500, 'Internal reason', action !== 'contact'),
		...(validIndex ? { childIndex } : {}),
		...(child ? { child: {
			firstName: child['firstName'], lastName: child['lastName'], birthDate: child['birthDate'],
		} } : {}),
	};
};

function editRosterChild(child: Child, input: ReviewActionInput): Child {
	const edit = input.child;
	if (!edit) return invalid('Updated child details are required.');
	const canonical = canonicalizeChild({
		id: child.id ?? input.childIndex,
		firstName: edit.firstName,
		lastName: edit.lastName,
		dateOfBirth: edit.birthDate,
		toyType: child.toyType,
	});
	return {
		...child,
		firstName: canonical.firstName,
		lastName: canonical.lastName,
		dateOfBirth: canonical.dateOfBirth,
		...(canonical.ageGroup ? { ageGroup: canonical.ageGroup } : {}),
	};
}

/** All shopper/slot/audit/outbox changes are one transaction. No email is sent in it. */
export default async function performRegistrationReviewAction(
	request: CallableRequest<unknown>,
	app: App = admin.app(),
	now: Date = new Date(),
	prepareQr: typeof ensureSignupQrCode = ensureSignupQrCode,
	auth?: Parameters<typeof performRegistrationReviewDenylistAction>[1],
): Promise<ReviewActionResult | ReviewDenylistActionResult> {
	const actorUid = requireRegistrationReviewRequestAccess(request);
	const input = parseInput(request.data);
	const { registrationId, mutationId, action, notification } = input;
	if (action === 'blacklist' || action === 'unblacklist') {
		return performRegistrationReviewDenylistAction(
			getFirestore(app),
			auth ?? getAuth(app),
			actorUid,
			{ ...input, action },
			now,
		);
	}
	const db = getFirestore(app);
	const operation = reviewAction(db, actorUid, input, now);
	const {
		caseRef, receiptRef, registrationRef, profileRef, staffRef, checkInRef, accessRef, removedRosterRef, digest,
	} = operation;
	const qrIntentRef = caseRef.collection('qrIntents').doc(mutationId);
	const indexRef = db.collection(COLLECTION_SCHEMA.registrationSearchIndex).doc(registrationId);
	const run = (
		preparedQr?: ReviewQrIntent,
	): Promise<ReviewActionResult | ReviewQrIntent> =>
		db.runTransaction(async (transaction) => {
			const [caseSnapshot, prior, current, profile, staff, checkedIn, access, removedRoster] =
				await transaction.getAll(
					caseRef, receiptRef, registrationRef, profileRef, staffRef, checkInRef, accessRef, removedRosterRef,
				);
			requireCaseMember(caseSnapshot, registrationId);
			if (prior.exists) {
				if (prior.get('digest') !== digest)
					throw new HttpsError(
						'already-exists',
						'This action ID has already been used.',
					);
				return prior.get('result') as ReviewActionResult;
			}
			if (!isRegistrationReviewReason(action, input.reason))
				return invalid('Choose a valid reason for this action.');
			if (notification && isRegistrationReviewChildAction(action))
				return invalid('Child changes do not send shopper email.');
			const registration = current.data() as Registration | undefined;
			if (
				!registration ||
				registration.programYear !== PROGRAM_YEAR ||
				!profile.exists
			)
				return blocked('Select a current shopper registration.');
			if (
				staff.exists ||
				(registration.uid && registration.uid !== registrationId)
			)
				throw new HttpsError(
					'permission-denied',
					'Select a shopper account.',
				);
			requireReviewRevision(current, input.expectedRevision);
			if (checkedIn.exists || registration.hasCheckedIn)
				return blocked('This registration has checked in.');
			const email = (registration.emailAddress ?? '')
				.trim()
				.toLowerCase();
			if (notification && (notification.recipient !== email || !email))
				throw new HttpsError(
					'aborted',
					'The email address changed. Refresh the case and review it again.',
				);
			const result: ReviewActionResult = {
				action,
				registrationId,
				notification: notification ? 'queued' : 'not-requested',
			};
			const audit: ReviewAudit = {};
			const delivery: ReviewDelivery = {};
			switch (action) {
				case 'contact':
					break;
				case 'cancel': {
					const { dateTimeSlot: slot, registrationSubmittedOn, qrcode, qrCodeStoragePath, cancelledOn } = registration;
					if (!registrationSubmittedOn || !slot?.id || !slot.dateTime || !qrcode || !qrCodeStoragePath || cancelledOn) {
						return blocked('Only a current submitted registration with an appointment can be canceled.');
					}
					const cancellation = db.collection(COLLECTION_SCHEMA.cancellations).doc();
					const { log, changes } = cancellationDocuments(cancellation.id, registrationId, actorUid, now, {
						qrcode, qrCodeStoragePath, previousDateTimeSlot: slot,
					});
					delivery.cancellationLogId = cancellation.id;
					audit.priorRegistration = {
						originalSubmittedOn: normalizeDateTime(registrationSubmittedOn), previousDateTimeSlot: slot,
					};
					transaction.create(cancellation, { ...log, source: 'registration-review', ...audit.priorRegistration });
					transaction.update(registrationRef, {
						...changes,
						dateTimeSlot: FieldValue.delete(), registrationSubmittedOn: FieldValue.delete(),
						eventReminderQueuedOn: false, eventReminderSentOn: false, eventReminderFailedOn: false,
					});
					// Only the derived active-search index is removed; the registration and history remain.
					transaction.delete(indexRef);
					break;
				}
				case 'reinstate': {
					await assertRegistrationReviewAllowed(
						db,
						{
							uid: registrationId,
							email: registration.emailAddress,
						},
						transaction,
					);
					const cancellationId = registration.cancellationLogId;
					if (
						!registration.cancelledOn ||
						registration.registrationSubmittedOn ||
						!cancellationId ||
						!registration.qrcode ||
						!registration.qrCodeStoragePath
					) {
						return blocked(
							'A current canceled registration is required.',
						);
					}
					const cancellation = await transaction.get(
						db
							.collection(COLLECTION_SCHEMA.cancellations)
							.doc(cancellationId),
					);
					const originalSlotId = cancellation.get(
						'previousDateTimeSlot.id',
					) as string | undefined;
					if (
						!cancellation.exists ||
						cancellation.get('uid') !== registrationId ||
						cancellation.get('programYear') !== PROGRAM_YEAR ||
						!originalSlotId
					) {
						return blocked(
							'The original appointment is unavailable.',
						);
					}
					const originalSlot = await transaction.get(
						db.collection('dateTimeSlots').doc(originalSlotId),
					);
					if (
						!originalSlot.exists ||
						originalSlot.get('programYear') !== PROGRAM_YEAR ||
						!originalSlot.get('dateTime')
					) {
						return blocked(
							'The original appointment is unavailable.',
						);
					}
					// Reserve a single immutable replacement before writing to Storage.
					// A lost reply or concurrent retry uses the same QR intent.
					const qrSnapshot = await transaction.get(qrIntentRef);
					if (
						qrSnapshot.exists &&
						qrSnapshot.get('digest') !== digest
					) {
						throw new HttpsError(
							'already-exists',
							'This action ID has already been used.',
						);
					}
					const qrIntent: ReviewQrIntent = qrSnapshot.exists
						? {
								qrIntent: true,
								code: qrSnapshot.get('code') as string,
								path: qrSnapshot.get('path') as string,
							}
						: {
								qrIntent: true,
								code: generateId(8),
								path: createQrCodeStoragePath(registrationId),
							};
					if (!preparedQr) {
						if (!qrSnapshot.exists)
							transaction.create(qrIntentRef, {
								...qrIntent,
								digest,
								createdOn: now,
							});
						return qrIntent;
					}
					if (
						!qrSnapshot.exists ||
						preparedQr.code !== qrIntent.code ||
						preparedQr.path !== qrIntent.path
					) {
						throw new HttpsError(
							'aborted',
							'The replacement confirmation changed. Refresh and try again.',
						);
					}
					delivery.qrcode = qrIntent.code;
					// Like normal submission, capacity is tracked by reconciliation, not a slot write.
					transaction.update(registrationRef, {
						dateTimeSlot: {
							id: originalSlotId,
							dateTime: originalSlot.get('dateTime') as unknown,
						},
						registrationSubmittedOn:
							cancellation.get('originalSubmittedOn') ?? now,
						qrcode: qrIntent.code,
						qrCodeStoragePath: qrIntent.path,
						qrCodeGeneratedOn: now,
						qrCodeGenerationFailedOn: false,
						includedInCounts: false,
						includedInRegistrationStats: false,
						cancelledOn: FieldValue.delete(),
						cancelledByUid: FieldValue.delete(),
						cancellationLogId: FieldValue.delete(),
					});
					transaction.set(
						indexRef,
						searchIndex(
							{ ...registration, qrcode: qrIntent.code },
							registrationId,
						),
					);
					break;
				}
				case 'disable':
				case 'enable': {
					const disabled = action === 'disable';
					if ((access.get('disabled') === true) === disabled)
						return blocked(
							'Shopper access is already in that state.',
						);
					transaction.set(accessRef, { disabled }, { merge: true });
					const accessAudit = {
						disabled,
						reason: disabled ? input.reason : null,
						evidenceId: null,
						disposition: disabled
							? 'disabled'
							: 'reviewed-and-cleared',
						updatedBy: actorUid,
						updatedAt: now,
					};
					transaction.set(
						accessRef.collection('audit').doc('current'),
						accessAudit,
					);
					transaction.create(
						accessRef.collection('audit').doc(),
						accessAudit,
					);
					// Refresh the optimistic version even though access lives in its own protected document.
					transaction.update(registrationRef, {
						registrationReviewChangedOn: now,
					});
					break;
				}
				case 'editChild':
				case 'removeChild':
				case 'restoreChild': {
					const children = [...(registration.children ?? [])];
					const removed = [
						...((removedRoster.get('children') as
							Child[] | undefined) ?? []),
					];
					const childIndex = input.childIndex;
					if (childIndex === undefined)
						return invalid('Choose an existing child.');
					const previousChild = (action === 'restoreChild' ? removed : children)[childIndex];
					if (!previousChild)
						return blocked(
							'This child is no longer on the registration.',
						);
					audit.previousChild = previousChild;
					audit.childIndex = childIndex;
					if (action === 'editChild') {
						children[childIndex] = editRosterChild(
							previousChild,
							input,
						);
					} else if (action === 'removeChild') {
						if (
							registration.registrationSubmittedOn &&
							children.length === 1
						) {
							return blocked(
								'A submitted registration needs at least one child. Cancel it instead.',
							);
						}
						removed.push(previousChild);
						children.splice(childIndex, 1);
					} else {
						if (
							previousChild.id !== undefined &&
							children.some(({ id }) => id === previousChild.id)
						) {
							return blocked(
								'This child is already on the registration.',
							);
						}
						children.push(previousChild);
						removed.splice(childIndex, 1);
					}
					if (action !== 'editChild')
						transaction.set(removedRosterRef, {
							children: removed,
						});
					transaction.update(registrationRef, {
						children,
						includedInRegistrationStats: false,
					});
					break;
				}
			}
			operation.record(transaction, {
				result, registration, profile,
				waitingForShopper: action === 'contact' && caseSnapshot.get('status') !== 'resolved',
				audit, delivery,
			});
			return result;
		});
	const result = await run();
	if (!('qrIntent' in result)) return result;
	await prepareQr(registrationId, result.path, result.code);
	const committed = await run(result);
	if ('qrIntent' in committed)
		throw new HttpsError(
			'internal',
			'The registration was not reinstated.',
		);
	return committed;
}
