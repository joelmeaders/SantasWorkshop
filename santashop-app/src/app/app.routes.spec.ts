import { TranslateService } from '@ngx-translate/core';
import { ShopperAccessService } from './core/services/shopper-access.service';
import { TestBed } from '@angular/core/testing';
import { Router, type CanActivateFn, type CanMatchFn } from '@angular/router';
import { ErrorHandlerService, AuthService } from '@santashop/core/customer';
import { firstValueFrom, of, type Observable } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from './app.routes';
import { preRegistrationRoutes } from './features/pre-registration/pre-registration.routes';

describe('customer routes', () => {
	let user: { uid: string } | null;
	const logout = vi.fn();
	const verify = vi.fn();
	const handleError = vi.fn();
	const createUrlTree = vi.fn().mockName('Router.createUrlTree');
	const getCurrentNavigation = vi.fn();

	beforeEach((): void => {
		user = null;
		vi.resetAllMocks();
		createUrlTree.mockReset().mockReturnValue({ redirected: true });
		getCurrentNavigation.mockReset().mockReturnValue(null);
		TestBed.configureTestingModule({
			providers: [
				{
					provide: AuthService,
					useValue: {
						get currentUser$(): Observable<unknown> { return of(user); },
						currentUser: (): typeof user => user,
						logout,
					},
				},
				{ provide: ShopperAccessService, useValue: { verify } },
				{ provide: ErrorHandlerService, useValue: { handleError } },
				{
					provide: TranslateService,
					useValue: { instant: (key: string): string => key },
				},
				{
					provide: Router,
					useValue: { createUrlTree, getCurrentNavigation },
				},
			],
		});
	});

	it('keeps authenticated registration routes behind one lazy route group', (): void => {
		expect(routes.map((route) => route.path)).toEqual(['', 'sign-up', 'pre-registration', '**']);
		const preRegistration = routes.find((route) => route.path === 'pre-registration');
		expect(preRegistration?.canMatch).toHaveLength(1);
		expect(preRegistration?.children).toBeUndefined();
		expect(preRegistration?.loadComponent).toBeUndefined();
		expect(preRegistration?.loadChildren).toEqual(expect.any(Function));
	});

	it('redirects anonymous visitors to sign-in with their requested return URL', async (): Promise<void> => {
		getCurrentNavigation.mockReturnValue({
			extractedUrl: { toString: () => '/pre-registration/profile?tab=contact' },
		});
		const guard = routes.find((route) => route.path === 'pre-registration')?.canMatch?.[0] as CanMatchFn;
		const result = TestBed.runInInjectionContext(() =>
			guard(
				{} as never,
				[{ path: 'pre-registration' }, { path: 'profile' }] as never,
				{} as never,
			),
		);

		await expect(firstValueFrom(result as Observable<unknown>)).resolves.toEqual({ redirected: true });
		expect(createUrlTree).toHaveBeenCalledWith(['/'], {
			queryParams: {
				mode: 'sign-in',
				returnUrl: '/pre-registration/profile?tab=contact',
			},
		});
	});

	it.each(['granted', 'denied', 'signed-out', 'failure', 'replaced'])(
		'checks shopper access before activating protected routes when access is %s', async result => {
			if (result !== 'signed-out') user = { uid: 'initial' };
			verify.mockImplementation(async () => {
				if (result === 'replaced') user = { uid: 'replacement' };
				if (result === 'failure' || result === 'replaced') throw new Error('offline');
				return result === 'granted';
			});
			const guard = preRegistrationRoutes[0].canActivate?.[0] as CanActivateFn;
			const decision = await TestBed.runInInjectionContext(() => guard({} as never, {} as never));
			expect(decision).toEqual(result === 'granted' ? true : { redirected: true });
			if (result === 'signed-out') expect(verify).not.toHaveBeenCalled();
			else expect(verify).toHaveBeenCalledExactlyOnceWith('initial');
			if (result === 'failure') {
				expect(logout).toHaveBeenCalledExactlyOnceWith(false);
				expect(handleError).toHaveBeenCalledWith({ details: 'SHOPPER_ACCESS.VERIFICATION_FAILED' });
			} else {
				expect(logout).not.toHaveBeenCalled();
				expect(handleError).not.toHaveBeenCalled();
			}
		},
	);

	it('allows anonymous visitors into public routes and redirects signed-in visitors', async (): Promise<void> => {
		const guard = routes[0].canActivate?.[0] as CanActivateFn;
		const anonymous = TestBed.runInInjectionContext(() => guard({} as never, {} as never));
		await expect(firstValueFrom(anonymous as Observable<unknown>)).resolves.toBe(true);

		user = { uid: 'customer-1' };
		const signedIn = TestBed.runInInjectionContext(() => guard({} as never, {} as never));
		await expect(firstValueFrom(signedIn as Observable<unknown>)).resolves.toEqual({ redirected: true });
		expect(createUrlTree).toHaveBeenCalledWith(['/pre-registration/overview']);
	});
});
