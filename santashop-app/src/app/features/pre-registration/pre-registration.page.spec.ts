import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '@santashop/core';
import { FunctionsWrapper } from '@santashop/core/customer';
import { BehaviorSubject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { deferred } from '../../../../../test-helpers/vitest';
import { ShopperAccessService } from '../../core/services/shopper-access.service';
import { PreRegistrationPage } from './pre-registration.page';
import { provideShopperAccessWatch } from './shopper-access-watch';

afterEach(() => {
	vi.useRealTimers();
});

it('rechecks visible sessions, pauses on restrictions and stops polling after sign-out', async () => {
	vi.useFakeTimers();
	const currentUser$ = new BehaviorSubject<{ uid: string } | null>({
		uid: 'first',
	});
	const lifecycle = Object.assign(new EventTarget(), {
		visibilityState: 'hidden',
	});
	const status = { disabled: true, hasActiveRegistration: true };
	const read = vi
		.fn()
		.mockRejectedValueOnce(new Error('offline'))
		.mockResolvedValueOnce({ data: { disabled: false } })
		.mockResolvedValue({ data: status });
	const pending = deferred<boolean>();
	const handleLiveRestriction = vi
		.fn()
		.mockReturnValueOnce(pending.promise)
		.mockResolvedValue(true);
	const navigateByUrl = vi.fn();
	TestBed.configureTestingModule({
		providers: [
			PreRegistrationPage,
			provideShopperAccessWatch(),
			{ provide: AuthService, useValue: { currentUser$ } },
			{ provide: Router, useValue: { navigateByUrl } },
			{ provide: DOCUMENT, useValue: lifecycle },
			{
				provide: FunctionsWrapper,
				useValue: { callableWrapper: (): typeof read => read },
			},
			{
				provide: ShopperAccessService,
				useValue: { handleLiveRestriction },
			},
		],
	});
	const page = TestBed.inject(PreRegistrationPage);
	await vi.advanceTimersByTimeAsync(30_000);
	expect(read).not.toHaveBeenCalled();
	lifecycle.visibilityState = 'visible';
	lifecycle.dispatchEvent(new Event('visibilitychange'));
	await vi.advanceTimersByTimeAsync(30_000);
	expect(read).toHaveBeenCalledTimes(2);
	expect(handleLiveRestriction).not.toHaveBeenCalled();
	expect(page.sessionActive()).toBe(true);
	await vi.advanceTimersByTimeAsync(30_000);
	expect(page.sessionActive()).toBe(false);
	expect(handleLiveRestriction).toHaveBeenCalledExactlyOnceWith(
		'first',
		status,
	);
	pending.resolve(false);
	await pending.promise;
	expect(page.sessionActive()).toBe(true);
	currentUser$.next({ uid: 'first' });
	expect(navigateByUrl).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(30_000);
	expect(page.sessionActive()).toBe(false);
	currentUser$.next({ uid: 'second' });
	expect(navigateByUrl).toHaveBeenCalledWith('/', { replaceUrl: true });
	currentUser$.next(null);
	read.mockClear();
	await vi.advanceTimersByTimeAsync(30_000);
	expect(read).not.toHaveBeenCalled();
});
