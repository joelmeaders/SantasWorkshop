import { Injectable, inject, type Signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { COLLECTION_SCHEMA, hasSlotCapacity, type DateTimeSlot } from '@santashop/models';
import { where } from 'firebase/firestore';
import { catchError, map, of, shareReplay, type Observable } from 'rxjs';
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

@Injectable()
export class AppointmentSlots {
	private readonly enabled = watchAppointmentSlots(inject(FireRepoLite), inject(PROGRAM_YEAR), 'enabled').pipe(
		takeUntilDestroyed(),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	/** Each picker releases its share on close. Undefined is pending, null means the read failed. */
	public watch(): Signal<DateTimeSlot[] | null | undefined> {
		return toSignal(this.enabled.pipe(catchError(() => of(null))));
	}
}
