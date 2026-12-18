import type { Signal } from '@angular/core';
import { isTransientReadError } from '@santashop/core';
import { sameAppointment, type DateTimeSlot } from '@santashop/models';
import { EMPTY, catchError, defer, takeWhile, tap, type MonoTypeOperatorFunction, type Observable } from 'rxjs';
import { refreshUntilCheckIn } from '../../core/services/registration-session';
import { isAvailable } from './appointment-availability';

export function refreshAppointments(
	checkedIn$: Observable<boolean>,
	current?: Signal<DateTimeSlot | undefined>,
): MonoTypeOperatorFunction<DateTimeSlot[]> {
	return source => defer(() => {
		let loaded = false;
		return source.pipe(
			tap(() => { loaded = true; }),
			catchError(error => {
				if (loaded && isTransientReadError(error)) return EMPTY;
				throw error;
			}),
			refreshUntilCheckIn(checkedIn$),
			takeWhile(slots => {
				if (!current) return true;
				const now = Date.now();
				return !slots.some(slot => isAvailable(slot, now) && !sameAppointment(current(), slot));
			}, true),
		);
	});
}
