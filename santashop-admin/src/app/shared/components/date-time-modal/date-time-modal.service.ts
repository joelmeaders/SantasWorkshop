import { Injectable, OnDestroy, inject } from '@angular/core';
import { FireRepoLite, PROGRAM_YEAR, timestampToDate } from '@santashop/core/admin/firestore';
import { COLLECTION_SCHEMA, DateTimeSlot } from '@santashop/models';
import { where } from 'firebase/firestore';
import { Observable, Subject, map, shareReplay, takeUntil } from 'rxjs';

export function injectEnabledSlots(scope: 'all' | 'open'): Observable<DateTimeSlot[]> {
	const constraints = [where('programYear', '==', inject(PROGRAM_YEAR)), where('enabled', '==', true)];
	return inject(FireRepoLite).collection<DateTimeSlot>(COLLECTION_SCHEMA.dateTimeSlots)
		.readMany(constraints, 'id')
		.pipe(map((slots) => slots
			.filter((slot) => scope === 'all' || (slot.slotsReserved ?? 0) < slot.maxSlots)
			.map((slot) => ({ ...slot, dateTime: timestampToDate(slot.dateTime) }))
			.sort((a, b) => a.dateTime.valueOf() - b.dateTime.valueOf()),
		));
}

@Injectable()
export class DateTimeModalService implements OnDestroy {
	private readonly destroy$ = new Subject<void>();
	public readonly availableSlots$ = injectEnabledSlots('all').pipe(
		takeUntil(this.destroy$),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	public ngOnDestroy(): void {
		this.destroy$.next();
		this.destroy$.complete();
	}
}
