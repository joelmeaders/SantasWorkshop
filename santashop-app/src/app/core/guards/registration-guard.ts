import { inject } from '@angular/core';
import { CanActivate, CanActivateChild, Router, UrlTree } from '@angular/router';
import { Observable, map, take } from 'rxjs';
import { PreRegistrationService } from '../services/pre-registration.service';

export abstract class RegistrationGuard implements CanActivate, CanActivateChild {
	private readonly router = inject(Router);
	protected abstract readonly requiresCompletion: boolean;
	public readonly isComplete$ = inject(PreRegistrationService).registrationCompleteResolved$.pipe(
		take(1),
		map((complete) => complete === this.requiresCompletion
			? true
			: this.router.parseUrl(complete ? 'pre-registration/confirmation' : 'pre-registration/overview')),
	);

	public canActivate(): Observable<boolean | UrlTree> {
		return this.isComplete$;
	}

	public canActivateChild(): Observable<boolean | UrlTree> {
		return this.isComplete$;
	}
}
