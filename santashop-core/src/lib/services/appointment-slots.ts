import { COLLECTION_SCHEMA, type DateTimeSlot } from '@santashop/models';
import { where } from 'firebase/firestore';
import { map, type Observable } from 'rxjs';
import { timestampToDate } from '../helpers/date-time';
import type { FireRepoLite } from './fire-repo-lite.service';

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
			.filter((slot) => scope !== 'open' || (slot.slotsReserved ?? 0) < slot.maxSlots)
			.map((slot) => ({ ...slot, dateTime: timestampToDate(slot.dateTime) }))
			.sort((a, b) => a.dateTime.valueOf() - b.dateTime.valueOf()),
		));
}
