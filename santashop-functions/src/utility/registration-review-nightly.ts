import type { App } from 'firebase-admin/app';
import {
	FieldPath,
	FieldValue,
	getFirestore,
	Timestamp,
	type DocumentSnapshot, type DocumentReference, type Query, type Transaction,
	type Firestore,
} from 'firebase-admin/firestore';
import { COLLECTION_SCHEMA } from '../models';
import {
	compareReviewPriority, indexReviewRoster, reviewCandidates, reviewPair, type ReviewRosterIndex,
	prepareTransientReviewRegistration,
	type PreparedRegistration,
	type ReviewRegistration,
} from './registration-review';
import {
	getRegistrationReviewSeason,
	makeStoredReviewCase,
} from './registration-review-store';

export const REGISTRATION_REVIEW_NIGHTLY_MAX_STEPS = 1_000;
const BASELINE_PAGES_PER_RUN = 20;
const BASELINE_PAGE_SIZE = 50;
const CANDIDATE_PAGE_SIZE = 40;
const WORK_BUDGET_MS = 300_000;
const TRANSACTION_OPTIONS = { maxAttempts: 3 };

type CandidateIndex = {
	byName: ReviewRosterIndex;
	readTime: Timestamp;
};

type PendingRoster = {
	eventId: string;
	revision?: string;
	after?: string;
};

type NightlyStep = { created: number } | undefined;

const optionalText = (value: unknown): string | undefined =>
	typeof value === 'string' ? value : undefined;

function isoDate(value: unknown): string | undefined {
	if (value instanceof Timestamp) return value.toDate().toISOString();
	if (value instanceof Date && Number.isFinite(value.getTime()))
		return value.toISOString();
	return typeof value === 'string' && Number.isFinite(Date.parse(value))
		? value
		: undefined;
}

/** Only current, submitted online shoppers can become new review candidates. */
function rosterSource(
	snapshot: DocumentSnapshot,
	season: number,
): ReviewRegistration | undefined {
	const row = snapshot.data();
	if (
		!row ||
		row['programYear'] !== season ||
		!isoDate(row['registrationSubmittedOn']) ||
		row['cancelledOn']
	) {
		return undefined;
	}

	const rawChildren: unknown = row['children'];
	const children: ReviewRegistration['children'] = Array.isArray(rawChildren)
		? rawChildren.flatMap((value: unknown) => {
				if (typeof value !== 'object' || !value) return [];
				const child = value as Record<string, unknown>;
				const firstName = optionalText(child['firstName']);
				if (!firstName || child['enabled'] === false) return [];
				return [
					{
						firstName,
						lastName: optionalText(child['lastName']),
						birthDate: isoDate(child['dateOfBirth']),
					},
				];
			})
		: [];

	return {
		id: snapshot.id,
		accountId: snapshot.id,
		season,
		active: true,
		children,
		adultFirstName: optionalText(row['firstName']),
		adultLastName: optionalText(row['lastName']),
		zip: optionalText(row['zipCode']),
	};
}

/**
 * Firestore redelivery is harmless: persist only a dirty reference, then
 * reconcile current data rather than trusting the triggering snapshot's order.
 */
export async function recordRegistrationReviewDelta(
	db: Firestore,
	season: number,
	event: {
		id: string;
		before: DocumentSnapshot;
		after: DocumentSnapshot;
	},
): Promise<boolean> {
	const before = prepareRoster(event.before, season);
	const after = prepareRoster(event.after, season);
	if (JSON.stringify(before) === JSON.stringify(after)) return false;
	const root = getRegistrationReviewSeason(db, season);
	const pending = root.collection('pendingRosters').doc(event.after.id);

	return db.runTransaction(async (transaction) => {
		const previous = (await transaction.get(pending)).data() as
			PendingRoster | undefined;
		// A queued ID is enough. The worker reads the current roster and
		// resumes its cursor only if the matching fields are still unchanged.
		if (previous) return false;
		const eventRevision = event.after.updateTime;
		if (eventRevision) {
			const processed = await transaction.get(
				root.collection('rosterIndex').doc(event.after.id),
			);
			const sourceRevision: unknown = processed.get('sourceUpdateTime');
			if (
				sourceRevision instanceof Timestamp &&
				eventRevision.valueOf() <= sourceRevision.valueOf()
			)
				return false;
		}
		transaction.set(pending, {
			eventId: event.id,
			queuedAt: FieldValue.serverTimestamp(),
		});
		return true;
	}, TRANSACTION_OPTIONS);
}

function prepareRoster(
	snapshot: DocumentSnapshot,
	season: number,
): PreparedRegistration | undefined {
	const source = rosterSource(snapshot, season);
	if (!source) return undefined;
	const registration = prepareTransientReviewRegistration(source);
	return {
		...registration,
		children: [...registration.children].sort((a, b) => compareBytes(JSON.stringify(a), JSON.stringify(b))),
	};
}

async function loadCandidateIndex(
	db: Firestore,
	season: number,
): Promise<CandidateIndex> {
	const population = await db
		.collection(COLLECTION_SCHEMA.registrations)
		.where('programYear', '==', season)
		.select(
			'programYear',
			'registrationSubmittedOn',
			'cancelledOn',
			'children',
			'firstName',
			'lastName',
			'zipCode',
		)
		.get();
	const byName: ReviewRosterIndex = new Map();
	for (const row of population.docs) {
		const registration = prepareRoster(row, season);
		if (registration) indexReviewRoster(byName, registration);
	}
	return { byName, readTime: population.readTime };
}

// Keep Firestore's UTF-8 document order for the cursor, independent of the display sort.
function compareBytes(left: string, right: string): number {
	return Buffer.compare(Buffer.from(left), Buffer.from(right));
}

function pendingRosters(root: DocumentReference, cutoff: Timestamp): Query {
	return root.collection('pendingRosters').where('queuedAt', '<=', cutoff).orderBy('queuedAt').limit(1);
}

async function createMatchingCases(
	transaction: Transaction, root: DocumentReference, registration: PreparedRegistration,
	candidates: PreparedRegistration[], at: string,
): Promise<number> {
	const proposals = candidates.map((candidate) => reviewPair(registration, candidate, at))
		.filter((review) => review !== undefined).sort(compareReviewPriority);
	if (!proposals.length) return 0;
	const cases = root.collection('cases');
	const known = await transaction.getAll(...proposals.map(({ id }) => cases.doc(id)), { fieldMask: [] });
	const fresh = proposals.filter((_, i) => !known[i]?.exists);
	if (!fresh.length) return 0;

	// Recheck only new matches. A candidate could have changed or canceled before its delta arrived.
	const registrations = root.firestore.collection(COLLECTION_SCHEMA.registrations);
	const byId = new Map(candidates.map((row) => [row.id, JSON.stringify(row)]));
	const byShopper = new Map(fresh.map((review) => {
		const [left, right] = review.registrations;
		return [left === registration.id ? right : left, review];
	}));
	const live = await transaction.getAll(...Array.from(byShopper.keys(), (id) => registrations.doc(id)));
	let created = 0;
	for (const snapshot of live) {
		const review = byShopper.get(snapshot.id);
		if (!review || JSON.stringify(prepareRoster(snapshot, registration.season)) !== byId.get(snapshot.id)) continue;
		transaction.create(cases.doc(review.id), makeStoredReviewCase(review));
		created++;
	}
	return created;
}

async function runNightlyStep(
	db: Firestore,
	season: number,
	index: CandidateIndex,
	cutoff: Timestamp,
	at: string,
): Promise<NightlyStep> {
	const root = getRegistrationReviewSeason(db, season);
	const registrations = db.collection(COLLECTION_SCHEMA.registrations);
	return db.runTransaction(async (transaction) => {
		const [pending] = (await transaction.get(pendingRosters(root, cutoff))).docs;
		if (!pending) return undefined;

		const projectionRef = root.collection('rosterIndex').doc(pending.id);
		const [source, previous] = await transaction.getAll(
			registrations.doc(pending.id),
			projectionRef,
		);
		// A source edited after the population snapshot could only be matched
		// against stale counterparts. Move it past this run's cutoff so the
		// next run sees both new versions before marking either processed.
		if (
			source.updateTime &&
			source.updateTime.valueOf() > index.readTime.valueOf()
		) {
			transaction.update(pending.ref, {
				queuedAt: FieldValue.serverTimestamp(),
			});
			return { created: 0 };
		}
		const registration = prepareRoster(source, season);
		const revision = source.updateTime?.valueOf();
		const processed: unknown = previous.get('sourceUpdateTime');
		if (
			!registration ||
			!revision ||
			(processed instanceof Timestamp && revision <= processed.valueOf())
		) {
			if (!registration && previous.exists)
				transaction.delete(projectionRef);
			transaction.delete(pending.ref);
			return { created: 0 };
		}

		const marker = pending.data() as PendingRoster;
		const after = marker.revision === revision ? marker.after : undefined;
		const candidates = reviewCandidates(index.byName, registration)
			.filter((row) => !after || compareBytes(row.id, after) > 0)
			.sort((a, b) => compareBytes(a.id, b.id));
		const records = candidates.slice(0, CANDIDATE_PAGE_SIZE);
		const created = await createMatchingCases(transaction, root, registration, records, at);
		if (candidates.length > CANDIDATE_PAGE_SIZE) {
			transaction.update(pending.ref, {
				revision,
				after: records.at(-1)!.id,
			});
		} else {
			transaction.set(projectionRef, {
				sourceUpdateTime: source.updateTime,
			});
			transaction.delete(pending.ref);
		}
		return { created };
	}, TRANSACTION_OPTIONS);
}

/** Only queued revisions initiate comparisons; the population is read once per nonempty run. */
export async function runRegistrationReviewNightly(
	db: Firestore,
	season: number,
	cutoff: Date,
	maxSteps = REGISTRATION_REVIEW_NIGHTLY_MAX_STEPS,
): Promise<{ steps: number; created: number; mayHaveMore: boolean }> {
	const at = cutoff.toISOString();
	const highWater = Timestamp.fromDate(cutoff);
	const deadline = Date.now() + WORK_BUDGET_MS;
	const pending = await pendingRosters(getRegistrationReviewSeason(db, season), highWater).get();
	if (pending.empty) return { steps: 0, created: 0, mayHaveMore: false };
	const index = await loadCandidateIndex(db, season);
	let steps = 0;
	let created = 0;
	while (steps < maxSteps && Date.now() < deadline) {
		const result = await runNightlyStep(db, season, index, highWater, at);
		if (!result) return { steps, created, mayHaveMore: false };
		steps++;
		created += result.created;
	}
	return { steps, created, mayHaveMore: true };
}

export async function runRegistrationReviewEmulatorBaseline(
	app: App,
	season: number,
): Promise<{ scanned: number; queued: number; mayHaveMore: boolean }> {
	if (
		app.options.projectId !== 'demo-registration-review' ||
		!/^127\.0\.0\.1:\d+$/u.test(
			process.env['FIRESTORE_EMULATOR_HOST'] ?? '',
		)
	) {
		throw new Error(
			'Registration review baseline requires its local demo emulator.',
		);
	}

	return seedRegistrationReviewBaselinePage(getFirestore(app), season);
}

/** Resume a one-time backfill of submitted registrations that predate capture. */
async function seedRegistrationReviewBaselinePage(
	db: Firestore,
	season: number,
	cutoff?: Timestamp,
): Promise<{ scanned: number; queued: number; mayHaveMore: boolean }> {
	const root = getRegistrationReviewSeason(db, season);
	const baseline = root.collection('run').doc('baseline');
	const pending = root.collection('pendingRosters');
	const index = root.collection('rosterIndex');

	return db.runTransaction(async (transaction) => {
		const checkpoint = await transaction.get(baseline);
		if (checkpoint.get('done') === true)
			return { scanned: 0, queued: 0, mayHaveMore: false };

		const query = db
			.collection(COLLECTION_SCHEMA.registrations)
			.where('programYear', '==', season)
			.orderBy(FieldPath.documentId())
			.select('programYear', 'registrationSubmittedOn', 'cancelledOn')
			.limit(BASELINE_PAGE_SIZE);
		const after = checkpoint.get('after') as string | undefined;
		const page = await transaction.get(
			after ? query.startAfter(after) : query,
		);
		const active = page.docs.filter((row) => rosterSource(row, season));
		const existing = active.length
			? await transaction.getAll(
					...active.map(({ id }) => pending.doc(id)),
					...active.map(({ id }) => index.doc(id)),
					{ fieldMask: [] },
				)
			: [];
		let queued = 0;
		for (const [i, { id }] of active.entries()) {
			if (existing[i]?.exists || existing[i + active.length]?.exists)
				continue;
			transaction.create(pending.doc(id), {
				eventId: 'baseline',
				queuedAt: cutoff ?? FieldValue.serverTimestamp(),
			});
			queued++;
		}

		const mayHaveMore = page.size === BASELINE_PAGE_SIZE;
		transaction.set(baseline, {
			done: !mayHaveMore,
			after: page.docs.at(-1)?.id ?? after ?? null,
		});
		return { scanned: page.size, queued, mayHaveMore };
	}, TRANSACTION_OPTIONS);
}

/** Seed existing registrations once, then classify only pending revisions. */
export async function buildNightlyRegistrationReview(
	db: Firestore,
	season: number,
	cutoff: Date,
): Promise<{
	steps: number;
	created: number;
	mayHaveMore: boolean;
	baselineScanned: number;
	baselineQueued: number;
}> {
	const seedDeadline = Date.now() + 20_000;
	const highWater = Timestamp.fromDate(cutoff);
	let baselineScanned = 0;
	let baselineQueued = 0;
	let baselinePending = true;
	for (
		let page = 0;
		page < BASELINE_PAGES_PER_RUN &&
		baselinePending &&
		Date.now() < seedDeadline;
		page++
	) {
		const result = await seedRegistrationReviewBaselinePage(
			db,
			season,
			highWater,
		);
		baselineScanned += result.scanned;
		baselineQueued += result.queued;
		baselinePending = result.mayHaveMore;
	}
	const reviewed = await runRegistrationReviewNightly(db, season, cutoff);
	return {
		...reviewed,
		mayHaveMore: baselinePending || reviewed.mayHaveMore,
		baselineScanned,
		baselineQueued,
	};
}
