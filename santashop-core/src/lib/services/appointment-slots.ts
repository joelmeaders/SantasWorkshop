import { Injectable, inject, type Signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { COLLECTION_SCHEMA, hasSlotCapacity, type DateTimeSlot } from '@santashop/models';
import { where } from 'firebase/firestore/lite';
import { catchError, identity, map, of, ReplaySubject, share, type MonoTypeOperatorFunction, type Observable } from 'rxjs';
import { timestampToDate } from '../helpers/date-time';
import { PROGRAM_YEAR } from '../tokens';
import { FireRepoLite } from './fire-repo-lite.service';

// Staff editors and the registration overview also need disabled slots.
export function readAppointmentSlots(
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

@Injectable()
export class AppointmentSlots {
	private readonly enabled = readAppointmentSlots(inject(FireRepoLite), inject(PROGRAM_YEAR), 'enabled').pipe(
		takeUntilDestroyed(),
		// Share pending reads only. Reopening a picker must request fresh slots.
		share({ connector: () => new ReplaySubject(1) }),
	);

	/** Each picker releases its share on close. Undefined is pending, null means the read failed. */
	public watch(refresh: MonoTypeOperatorFunction<DateTimeSlot[]> = identity): Signal<DateTimeSlot[] | null | undefined> {
		return toSignal(this.enabled.pipe(refresh, catchError(() => of(null))));
	}
}
