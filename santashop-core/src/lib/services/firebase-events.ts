import type { NgZone } from '@angular/core';
import { Observable } from 'rxjs';

/** Each subscription owns one SDK listener. Re-enter Angular for values and errors. */
export function firebaseEvents<T>(
	zone: NgZone,
	listen: (next: (value: T) => void, error: (reason: unknown) => void) => () => void,
): Observable<T> {
	return new Observable<T>((observer) => listen(
		(value) => zone.run(() => observer.next(value)),
		(reason) => zone.run(() => observer.error(reason)),
	));
}
