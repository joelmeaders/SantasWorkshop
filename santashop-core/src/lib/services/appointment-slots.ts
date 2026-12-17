import { Injectable, inject, type Signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { COLLECTION_SCHEMA, hasSlotCapacity, type DateTimeSlot } from '@santashop/models';
import { where } from 'firebase/firestore';
import { catchError, map, of, shareReplay, startWith, switchMap, type Observable } from 'rxjs';
import { timestampToDate } from '../helpers/date-time';
import { PROGRAM_YEAR } from '../tokens';
import { FireRepoLite } from './fire-repo-lite.service';

// Staff editors need disabled slots. The registration overview also observes them
// so a change to the enabled state is reflected while the workspace is open.
export function watchAppointmentSlots(
	repo: FireRepoLite, year: number, scope: 'all' | 'enabled' | 'open',
): Observable<DateTimeSlot[]> {
	const constraints = [where('programYear', '==', year)];
	if (scope !== 'all') constraints.push(where('enabled', '==', true));
	return repo.collection<DateTimeSlot>(COLLECTION_SCHEMA.dateTimeSlots)
		.readMany(constraints, 'id')
		.pipe(map((slots) => slots
			.filter((slot) => scope !== 'open' || hasSlotCapacity(slot))
			.map((slot) => ({ ...slot, dateTime: timestampToDate(slot.dateTime) }))
			.sort((a, b) => a.dateTime.valueOf() - b.dateTime.valueOf()),
		));
}

export type AppointmentFeed = Observable<DateTimeSlot[]>;

@Injectable()
export class AppointmentSlots {
	public readonly availableSlots$ = watchAppointmentSlots(inject(FireRepoLite), inject(PROGRAM_YEAR), 'enabled').pipe(
		takeUntilDestroyed(),
		shareReplay({ bufferSize: 1, refCount: true }),
	);
}

/** Only an open picker needs a listener. Undefined means pending, null means the read failed. */
export function liveAppointments(feed: Signal<AppointmentFeed | undefined>): Signal<DateTimeSlot[] | null | undefined> {
	return toSignal(toObservable(feed).pipe(
		switchMap(source => source ? source.pipe(startWith(undefined), catchError(() => of(null))) : of(undefined)),
	));
}
