import { inject, type Provider } from '@angular/core';
import { FunctionsWrapper } from '@santashop/core/admin';
import { defer, map, type Observable } from 'rxjs';
import {
	REGISTRATION_REVIEW_READER,
	type RegistrationReviewReader,
	type ReviewCaseDetail,
	type ReviewCaseNote,
	type ReviewCaseRegistration,
	type ReviewMutationResult,
	type ReviewQueuePage,
} from './registration-review-reader';

type WireNote = Omit<ReviewCaseNote, 'author'> & { readonly actorUid: string };
type WireDetail = Omit<ReviewCaseDetail, 'notes' | 'records'> & {
	readonly notes?: readonly WireNote[];
	readonly registrationDetails?: readonly [
		ReviewCaseRegistration | null,
		ReviewCaseRegistration | null,
	];
};

function noteValue(note: WireNote): ReviewCaseNote {
	return { id: note.id, at: note.at, text: note.text, author: note.actorUid };
}

function detailValue(wire: WireDetail): ReviewCaseDetail {
	const { notes, registrationDetails, ...entry } = wire;
	return {
		...entry,
		...(notes ? { notes: notes.map(noteValue) } : {}),
		...(registrationDetails ? { records: registrationDetails } : {}),
	};
}

export function registrationReviewCallableReader(
	wrapper: Pick<FunctionsWrapper, 'callableWrapper'>,
): RegistrationReviewReader {
	function invoke<T>(name: string, data: unknown): Observable<T> {
		return defer(() => wrapper.callableWrapper<unknown, T>(name)(data)).pipe(map((result) => result.data));
	}
	return {
		list: (request) => invoke<ReviewQueuePage>('listRegistrationReviewCases', request),
		detail: (request) => invoke<WireDetail>('getRegistrationReviewCase', request).pipe(map(detailValue)),
		setStatus: (request) => invoke<WireDetail>('setRegistrationReviewStatus', request).pipe(map(detailValue)),
		performAction: (request) => invoke<ReviewMutationResult>('performRegistrationReviewAction', request),
		appendNote: (request) => invoke<WireDetail>('addRegistrationReviewNote', request).pipe(
			map((result) => {
				const note = result.notes?.find((entry) => entry.id === request.noteId);
				if (!note) throw new Error('Note receipt unavailable.');
				return noteValue(note);
			}),
		),
	};
}

export function provideRegistrationReview(): Provider {
	return {
		provide: REGISTRATION_REVIEW_READER,
		useFactory: () =>
			registrationReviewCallableReader(inject(FunctionsWrapper)),
	};
}
