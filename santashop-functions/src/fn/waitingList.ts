import type { Transaction } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import {
	COLLECTION_SCHEMA, WAITING_LIST_SOURCES, type Registration, type WaitingListSettings,
	type WaitingListSource, type WaitingListState,
} from '../models';
import { getBookingNow } from '../utility/booking-clock';
import { requireAuthenticatedUid } from '../utility/callable-validation';
import { assertRegistrationReviewAllowed } from '../utility/registration-review-denylist-access';
import { PROGRAM_YEAR } from '../utility/runtime-config';
import { getWaitingListAccess, type WaitingListAccess } from '../utility/waiting-list-settings';
import { mutateRegistration, mutationRequest } from './registrationMutation';
import { requireObject } from './registrationMutationSupport';

export const waitingListEligibility = (
	registration: Registration | undefined, settings: WaitingListSettings, hasCapacity: boolean,
): WaitingListState => {
	const state = (reason: WaitingListState['reason']): WaitingListState => ({
		reason, active: reason === 'joined', canJoin: reason === 'eligible',
	});
	if (!registration || registration.programYear !== PROGRAM_YEAR) return state('account-unavailable');
	if (registration.registrationSubmittedOn || registration.hasCheckedIn) return state('registered');
	if (registration.dateTimeSlot) return state('appointment-selected');
	if (registration.waitingList?.active) return state('joined');
	if (!settings.joiningEnabled) return state('disabled');
	return state(hasCapacity ? 'capacity-available' : 'eligible');
};

/** Only read schedule pages. A join transaction also guards against concurrent slot edits. */
export async function hasWaitingListCapacity(now: Date, transaction?: Transaction): Promise<boolean> {
	const base = admin.firestore().collection(COLLECTION_SCHEMA.dateTimeSlots)
		.where('programYear', '==', PROGRAM_YEAR)
		.where('enabled', '==', true)
		.where('dateTime', '>', now)
		.orderBy('dateTime')
		.limit(50);
	let query = base;
	for (;;) {
		const page = transaction ? await transaction.get(query) : await query.get();
		for (const doc of page.docs) {
			const { maxSlots, slotsReserved } = doc.data();
			if (Number.isFinite(maxSlots) && (slotsReserved ?? 0) < maxSlots) return true;
		}
		if (page.size < 50) return false;
		query = base.startAfter(page.docs[page.docs.length - 1]);
	}
}

async function membershipState(
	registration: Registration | undefined,
	{ settings, maintenanceModeEnabled }: WaitingListAccess,
	transaction?: Transaction, now?: Date,
): Promise<WaitingListState> {
	const state = waitingListEligibility(registration, settings, false);
	if (!state.canJoin || maintenanceModeEnabled) return state;
	const capacity = await hasWaitingListCapacity(now ?? await getBookingNow(admin.firestore()), transaction);
	return waitingListEligibility(registration, settings, capacity);
}

export async function getWaitingListState(request: CallableRequest<unknown>): Promise<WaitingListState> {
	const uid = requireAuthenticatedUid(request);
	requireObject(request.data, []);
	const [snapshot, access] = await Promise.all([
		admin.firestore().doc(`${COLLECTION_SCHEMA.registrations}/${uid}`).get(),
		getWaitingListAccess(),
	]);
	return membershipState(snapshot.data() as Registration | undefined, access);
}

export async function setWaitingListMembership(request: CallableRequest<unknown>): Promise<true> {
	const { uid, data, mutationId } = mutationRequest(request, 'active', 'source');
	const active = data['active'];
	const source = data['source'] as WaitingListSource;
	if (typeof active !== 'boolean') throw new HttpsError('invalid-argument', 'Choose whether to join or leave.');
	if (active && !WAITING_LIST_SOURCES.includes(source))
		throw new HttpsError('invalid-argument', 'Waiting list source is invalid.');

	const signature = JSON.stringify({ active, source: active ? source : null });
	const access = await getWaitingListAccess();
	const db = admin.firestore();
	const now = await getBookingNow(db);
	return mutateRegistration({ uid, mutationId, operation: 'setWaitingListMembership', signature }, async (context) => {
		const { registration, transaction, ref } = context;
		if (!registration) throw new HttpsError('not-found', 'Account registration record is unavailable.');
		if (!active) {
			if (registration.waitingList?.active) transaction.update(ref, { 'waitingList.active': false });
			return now;
		}
		await assertRegistrationReviewAllowed(db, { uid, email: registration.emailAddress }, transaction);
		const state = await membershipState(registration, access, transaction, now);
		if (state.active) return now;
		if (!state.canJoin)
			throw new HttpsError('failed-precondition', 'The waiting list is not available for this account.', {
				reason: state.reason,
			});
		transaction.update(ref, {
			waitingList: { active: true, joinedOn: new Date(), source, membershipId: mutationId },
		});
		return now;
	});
}
