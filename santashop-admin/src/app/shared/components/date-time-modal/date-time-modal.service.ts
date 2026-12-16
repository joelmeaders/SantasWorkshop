import { Injectable, OnDestroy, inject } from '@angular/core';
import { FireRepoLite, PROGRAM_YEAR, watchAppointmentSlots } from '@santashop/core/admin/firestore';
import { Subject, shareReplay, takeUntil } from 'rxjs';

@Injectable()
export class DateTimeModalService implements OnDestroy {
	private readonly destroy$ = new Subject<void>();
	public readonly availableSlots$ = watchAppointmentSlots(inject(FireRepoLite), inject(PROGRAM_YEAR), 'enabled').pipe(
		takeUntil(this.destroy$),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	public ngOnDestroy(): void {
		this.destroy$.next();
		this.destroy$.complete();
	}
}
