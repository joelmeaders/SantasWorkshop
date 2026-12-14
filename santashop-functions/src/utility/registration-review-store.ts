import { FieldPath, type DocumentReference, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import {
	normalizeReviewNote, normalizeReviewSearch, reviewNoteMaxLength, reviewStatuses, reviewTiers,
	type ReviewCase, type ReviewCaseWithNotes, type ReviewListRequest, type ReviewNote,
	type ReviewNoteRequest, type ReviewQueuePage, type ReviewQueueSummary, type ReviewStatusRequest,
} from '../models';
import { requireRegistrationReviewAccess } from './capabilities';
import { changeRegistrationReviewStatus } from './registration-review';

const MAX_EMAIL_REGISTRATIONS = 20;

type StoredCase = ReviewCase & {
	hasOpenStatus: boolean;
	tierRank: number;
	fullRosterFraction: number;
	leftId: string;
	rightId: string;
	searchReferences: readonly string[];
};

export type ReviewQueueRequest = Partial<ReviewListRequest>;

export function getRegistrationReviewSeason(db: Firestore, season: number): DocumentReference {
	if (!Number.isInteger(season) || season < 2000 || season > 2100)
		throw new HttpsError('invalid-argument', 'Invalid program year.');
	return db.collection('registrationReviewSeasons').doc(String(season));
}

function reportIdSortKey(id: string): string {
	// The report only accepts ASCII IDs. Store primary letter/punctuation
	// weights followed by lower-case-before-upper-case tie breakers.
	const primary = id.toLowerCase().replaceAll('_', '!').replaceAll('-', '"');
	const caseWeights = [...id].map((letter) => (/[A-Z]/u.test(letter) ? '1' : '0')).join('');
	return primary + ' ' + caseWeights;
}

export function makeStoredReviewCase(review: ReviewCase): StoredCase {
	return {
		...review,
		hasOpenStatus: review.status !== 'resolved',
		tierRank: reviewTiers.indexOf(review.tier),
		leftId: reportIdSortKey(review.registrations[0]),
		rightId: reportIdSortKey(review.registrations[1]),
		searchReferences: [review.id, ...review.registrations],
		fullRosterFraction: review.evidence.firstNameMatches / Math.max(...review.evidence.rosterSizes),
	};
}

// Only return public case fields. Search references and sort keys stay in Firestore.
function caseSummary({ id, season, registrations, tier, evidence, status, lastActionAt }: StoredCase): ReviewQueueSummary {
	return { id, season, registrations, tier, evidence, status, lastActionAt };
}

function caseRef(root: DocumentReference, id: unknown): DocumentReference {
	if (typeof id !== 'string' || !/^[a-f0-9]{64}$/u.test(id))
		throw new HttpsError('invalid-argument', 'Invalid review case identifier.');
	return root.collection('cases').doc(id);
}

async function readCase(ref: DocumentReference, transaction?: Transaction): Promise<ReviewCase> {
	const snapshot = await (transaction ? transaction.get(ref) : ref.get());
	const review = snapshot.data() as StoredCase | undefined;
	if (!review) throw new HttpsError('not-found', 'Review case not found.');
	return { ...caseSummary(review), history: review.history };
}

function parseQueueSearch({ search: value, searchMode: mode }: ReviewQueueRequest): string {
	if (mode !== undefined && mode !== 'exact' && mode !== 'email-prefix')
		throw new HttpsError('invalid-argument', 'Choose a valid registration review search mode.');
	const search = typeof value === 'string' ? normalizeReviewSearch(value, mode) : null;
	if (mode === 'email-prefix' && !search)
		throw new HttpsError('invalid-argument', 'Enter at least three characters from the start of the shopper email.');
	if (value === undefined) return '';
	if (search === null) {
		throw new HttpsError('invalid-argument', typeof value === 'string' && value.includes('@')
			? 'Enter a complete shopper email address.'
			: 'Enter a complete shopper email, case reference, or registration reference.');
	}
	return search;
}

async function searchReferences(
	root: DocumentReference, season: number, search: string, prefix: boolean,
): Promise<string[]> {
	if (!prefix && !search.includes('@')) return [search];

	// A cancelled registration retains its canonical email but no longer has a search index entry.
	const registrations = root.firestore.collection('registrations').where('programYear', '==', season);
	// ASCII prefixes permit an exclusive upper bound even with a Unicode suffix.
	const end = search.slice(0, -1) + String.fromCharCode(search.charCodeAt(search.length - 1) + 1);
	const query = prefix
		? registrations.orderBy('emailAddress').startAt(search).endBefore(end)
		: registrations.where('emailAddress', '==', search);
	const matches = await query.select().limit(MAX_EMAIL_REGISTRATIONS + 1).get().catch(() => {
		throw new HttpsError('unavailable', 'Shopper email lookup is unavailable.');
	});
	if (matches.size > MAX_EMAIL_REGISTRATIONS) {
		throw new HttpsError('resource-exhausted', prefix
			? 'Too many email matches. Enter more characters from the beginning of the email.'
			: 'Too many registrations share that email. Search for a registration or case reference instead.');
	}
	return matches.docs.map(({ id }) => id);
}

export async function listReviewCases(
	root: DocumentReference, season: number, request: CallableRequest<ReviewQueueRequest>,
): Promise<ReviewQueuePage> {
	requireRegistrationReviewAccess(request);
	const options = request.data ?? {};
	const { scope = 'open', limit = 25, after } = options;
	const search = parseQueueSearch(options);
	if (!['open', 'resolved', 'all'].includes(scope) || !Number.isInteger(limit) || limit < 1 || limit > 100)
		throw new HttpsError('invalid-argument', 'Invalid review queue options.');

	const cases = root.collection('cases');
	let query = scope === 'all' ? cases : cases.where('hasOpenStatus', '==', scope === 'open');
	const refs = search ? await searchReferences(root, season, search, options.searchMode === 'email-prefix') : [];
	if (search && !refs.length) return { cases: [], nextCursor: null };
	if (refs.length > 1) query = query.where('searchReferences', 'array-contains-any', refs);
	else if (refs.length) query = query.where('searchReferences', 'array-contains', refs[0]);

	// Same sort order as the report, projected onto queryable fields.
	query = query
		.orderBy('tierRank')
		.orderBy('evidence.exactDateMatches', 'desc')
		.orderBy('evidence.firstNameMatches', 'desc')
		.orderBy('fullRosterFraction', 'desc')
		.orderBy('leftId')
		.orderBy('rightId')
		.orderBy(FieldPath.documentId());
	if (after !== undefined) {
		const anchor = await caseRef(root, after).get();
		if (!anchor.exists) throw new HttpsError('not-found', 'Review queue cursor not found.');
		const saved = anchor.data() as StoredCase;
		if (search && !refs.some((ref) => saved.searchReferences?.includes(ref)))
			throw new HttpsError('invalid-argument', 'Start a new page when the review search changes.');
		query = query.startAfter(anchor);
	}
	const result = await query.limit(limit + 1).get();
	const page = result.docs.slice(0, limit);
	return {
		cases: page.map((doc) => caseSummary(doc.data() as StoredCase)),
		nextCursor: result.size > limit ? (page.at(-1)?.id ?? null) : null,
	};
}

export async function getReviewCase(
	root: DocumentReference, request: CallableRequest<{ id: string }>,
): Promise<ReviewCaseWithNotes> {
	requireRegistrationReviewAccess(request);
	const ref = caseRef(root, request.data?.id);
	const review = await readCase(ref);
	const notes = await ref.collection('notes').orderBy('at').orderBy(FieldPath.documentId()).get();
	return { ...review, notes: notes.docs.map((doc) => doc.data() as ReviewNote) };
}

export async function setReviewStatus(
	root: DocumentReference, request: CallableRequest<ReviewStatusRequest>, at: string,
): Promise<ReviewCase> {
	const actor = requireRegistrationReviewAccess(request);
	const ref = caseRef(root, request.data?.id);
	const status = request.data?.status;
	if (!reviewStatuses.includes(status)) throw new HttpsError('invalid-argument', 'Invalid review status.');
	return ref.firestore.runTransaction(async (transaction) => {
		const previous = await readCase(ref, transaction);
		const updated = changeRegistrationReviewStatus(previous, status, actor, at);
		if (updated !== previous) {
			transaction.update(ref, {
				status, lastActionAt: updated.lastActionAt, history: updated.history, hasOpenStatus: status !== 'resolved',
			});
		}
		return updated;
	});
}

export async function addReviewNote(
	root: DocumentReference, request: CallableRequest<ReviewNoteRequest>, at: string,
): Promise<ReviewCaseWithNotes> {
	const actorUid = requireRegistrationReviewAccess(request);
	const parent = caseRef(root, request.data?.id);
	const noteId = request.data?.noteId;
	const text = normalizeReviewNote(request.data?.text);
	if (typeof noteId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/u.test(noteId))
		throw new HttpsError('invalid-argument', 'Invalid internal note identifier.');
	if (text === null)
		throw new HttpsError('invalid-argument', `Enter a meaningful internal note of at most ${reviewNoteMaxLength} characters.`);

	const ref = parent.collection('notes').doc(noteId);
	await root.firestore.runTransaction(async (transaction) => {
		const [review, existing] = await transaction.getAll(parent, ref);
		if (!review?.exists) throw new HttpsError('not-found', 'Review case not found.');
		const previous = existing?.data() as ReviewNote | undefined;
		if (previous) {
			if (previous.actorUid === actorUid && previous.text === text) return;
			throw new HttpsError('already-exists', 'This internal note identifier is already in use.');
		}
		const note: ReviewNote = { id: noteId, text, actorUid, at };
		transaction.create(ref, note);
	});
	return getReviewCase(root, request);
}
