import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '@santashop/core';
import { FunctionsWrapper } from '@santashop/core/customer';
import { distinctUntilChanged, map, BehaviorSubject } from 'rxjs';
import { afterEach, expect, it, vi } from 'vitest';
import { deferred } from '../../../../../test-helpers/vitest';
import { ShopperAccessService } from '../../core/services/shopper-access.service';
import { ShopperSession } from './shopper-session';
import { provideShopperAccessWatch } from './shopper-access-watch';

afterEach(() => {
	vi.useRealTimers();
});

it('checks only on a return to the tab and ignores restrictions for a previous session', async () => {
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
	const stale = deferred<boolean>();
	const handleLiveRestriction = vi
		.fn()
		.mockReturnValueOnce(pending.promise)
		.mockReturnValueOnce(stale.promise);
	const navigateByUrl = vi.fn();
	TestBed.configureTestingModule({
		providers: [
			ShopperSession,
			provideShopperAccessWatch(),
			{ provide: AuthService, useValue: { currentUser$, uid$: currentUser$.pipe(map(user => user?.uid), distinctUntilChanged()) } },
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
	const session = TestBed.inject(ShopperSession);
	await vi.advanceTimersByTimeAsync(30_000);
	expect(read).not.toHaveBeenCalled();
	lifecycle.visibilityState = 'visible';
	const resume = async (): Promise<void> => {
		lifecycle.dispatchEvent(new Event('visibilitychange'));
		await vi.advanceTimersByTimeAsync(0);
	};
	await resume();
	await vi.advanceTimersByTimeAsync(120_000);
	expect(read).toHaveBeenCalledOnce();
	await resume();
	expect(read).toHaveBeenCalledTimes(2);
	expect(handleLiveRestriction).not.toHaveBeenCalled();
	expect(session.sessionActive()).toBe(true);
	await resume();
	expect(session.sessionActive()).toBe(false);
	expect(handleLiveRestriction).toHaveBeenCalledExactlyOnceWith(
		'first',
		status,
	);
	pending.resolve(false);
	await vi.advanceTimersByTimeAsync(0);
	expect(session.sessionActive()).toBe(true);
	currentUser$.next({ uid: 'first' });
	expect(navigateByUrl).not.toHaveBeenCalled();
	await resume();
	expect(session.sessionActive()).toBe(false);
	currentUser$.next({ uid: 'second' });
	expect(navigateByUrl).toHaveBeenCalledWith('/', { replaceUrl: true });
	stale.resolve(false);
	await vi.advanceTimersByTimeAsync(0);
	expect(session.sessionActive()).toBe(false);
	currentUser$.next(null);
	read.mockClear();
	await resume();
	expect(read).not.toHaveBeenCalled();
});
