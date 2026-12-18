import { computed, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { canCheckInToken, isAdminToken, isOwnerToken, type StaffRole } from '@santashop/models';
import { catchError, defer, filter, map, of, shareReplay, startWith, switchMap } from 'rxjs';
import { AuthService } from './auth.service';

/** Only staff routes need a token read. A pending identity must immediately lose the previous grants. */
@Injectable({ providedIn: 'root' })
export class StaffAccess {
	private readonly changes = inject(AuthService).currentUser$.pipe(
		switchMap(user => user ? defer(() => user.getIdTokenResult(false)).pipe(
			map(token => token.claims),
			catchError(() => of(null)),
			startWith(undefined),
		) : of(null)),
		takeUntilDestroyed(),
		shareReplay(1),
	);

	// Guards wait for the current token. Views hide privileged actions while it resolves.
	public readonly claimsResolved$ = this.changes.pipe(filter(claims => claims !== undefined));
	public readonly claims = toSignal(this.changes);
	public readonly isOwner = computed(() => isOwnerToken(this.claims()));
	public readonly isAdmin = computed(() => isAdminToken(this.claims()));
	public readonly isCheckin = computed(() => canCheckInToken(this.claims()));
	public readonly roles = computed((): StaffRole[] => {
		const roles = this.claims()?.['roles'];
		return Array.isArray(roles) ? roles : [];
	});

	public hasRole(role: StaffRole): boolean {
		return this.isAdmin() || this.roles().includes(role);
	}
}
