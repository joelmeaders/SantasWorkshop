import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router, UrlTree } from '@angular/router';
import { AuthService } from '@santashop/core/admin';
import { canCheckInToken, isAdminToken, isOwnerToken } from '@santashop/models';
import { Observable, map, take } from 'rxjs';

const grants = { owner: isOwnerToken, admin: isAdminToken, elevated: canCheckInToken };

function accessGuard(role: keyof typeof grants, redirectSignedIn = false): Observable<boolean | UrlTree> {
	const router = inject(Router);
	return inject(AuthService).claimsResolved$.pipe(
		take(1),
		map((claims) => {
			const allowed = grants[role](claims);
			if (redirectSignedIn) return allowed ? router.createUrlTree(['/admin']) : true;
			if (allowed) return true;
			return router.createUrlTree([role === 'owner' && claims ? '/admin/landing' : '/']);
		}),
	);
}

export const redirectLoggedInToAdminGuard: CanActivateFn = () => accessGuard('elevated', true);
export const checkInStaffGuard: CanActivateFn = () => accessGuard('elevated');
export const adminOnlyGuard: CanActivateFn = () => accessGuard('admin');
export const elevatedUserGuard: CanMatchFn = () => accessGuard('elevated');
export const ownerOnlyGuard: CanActivateFn = () => accessGuard('owner');
