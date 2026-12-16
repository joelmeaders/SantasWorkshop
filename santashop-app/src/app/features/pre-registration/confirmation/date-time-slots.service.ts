import { Injectable, inject } from '@angular/core';
import { FireRepoLite, PROGRAM_YEAR, watchAppointmentSlots } from '@santashop/core';
import { shareReplay } from 'rxjs';

@Injectable()
export class DateTimeSlotsService {
	public readonly availableSlots$ = watchAppointmentSlots(
		inject(FireRepoLite), inject(PROGRAM_YEAR), 'enabled',
	).pipe(shareReplay(1));
}
