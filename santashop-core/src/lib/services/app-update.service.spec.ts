import * as fc from 'fast-check';
import { ApplicationRef, DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { BehaviorSubject, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUpdateService } from './app-update.service';

describe('AppUpdateService', () => {
	let service: AppUpdateService;
	const reload = vi.fn();
	const lifecycle = Object.assign(new EventTarget(), {
		visibilityState: 'visible',
		defaultView: Object.assign(new EventTarget(), { location: { reload } }),
	});
	let versionUpdates: Subject<VersionEvent>;
	let unrecoverable: Subject<{
		type: 'UNRECOVERABLE_STATE';
		reason: string;
	}>;
	let isStable: BehaviorSubject<boolean>;
	let checkForUpdate: ReturnType<typeof vi.fn>;

	const readyEvent = {
		type: 'VERSION_READY',
		currentVersion: { hash: 'current' },
		latestVersion: { hash: 'latest' },
	} as VersionEvent;

	const readyEventWithHash = (hash: string): VersionEvent =>
		({
			type: 'VERSION_READY',
			currentVersion: { hash: 'current' },
			latestVersion: { hash },
		}) as VersionEvent;

	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
		TestBed.resetTestingModule();
	});

	beforeEach(() => {
		reload.mockClear();
		lifecycle.visibilityState = 'visible';
		versionUpdates = new Subject<VersionEvent>();
		unrecoverable = new Subject();
		isStable = new BehaviorSubject(false);
		checkForUpdate = vi.fn().mockResolvedValue(false);

		TestBed.configureTestingModule({
			providers: [
				{ provide: DOCUMENT, useValue: lifecycle },
				{
					provide: SwUpdate,
					useValue: {
						isEnabled: true,
						versionUpdates,
						unrecoverable,
						checkForUpdate,
					},
				},
				{
					provide: ApplicationRef,
					useValue: { isStable: isStable.asObservable() },
				},
			],
		});
		service = TestBed.inject(AppUpdateService);
	});

	it('dismisses only the announced version and preserves urgent notices across failed installs', () => {
		const failed: VersionEvent = {
			type: 'VERSION_INSTALLATION_FAILED',
			version: { hash: 'latest' },
			error: 'download failed',
		};
		fc.assert(
			fc.property(
				fc.uuid(),
				fc.integer({ min: 1, max: 8 }),
				(hash, repeats) => {
					service.dismiss();
					versionUpdates.next(failed);
					expect(service.notice()).toBe('failed');
					versionUpdates.next(readyEventWithHash('first-' + hash));
					versionUpdates.next(failed);
					expect(service.notice()).toBe('ready');
					service.dismiss();
					for (let i = 0; i < repeats; i++)
						versionUpdates.next(
							readyEventWithHash('first-' + hash),
						);
					expect(service.notice()).toBeNull();
					versionUpdates.next(readyEventWithHash('next-' + hash));
					expect(service.notice()).toBe('ready');
					unrecoverable.next({
						type: 'UNRECOVERABLE_STATE',
						reason: 'missing chunk',
					});
					expect(service.notice()).toBe('unrecoverable');
					versionUpdates.next(failed);
					expect(service.notice()).toBe('unrecoverable');
					expect(checkForUpdate).not.toHaveBeenCalled();
				},
			),
			{ seed: 20261213, numRuns: 20 },
		);
	});
	it('checks after stability and handles a rejected check safely', async () => {
		checkForUpdate.mockRejectedValueOnce(new Error('offline'));
		isStable.next(true);

		await Promise.resolve();

		expect(checkForUpdate).toHaveBeenCalledOnce();
		expect(service.notice()).toBe('failed');
	});

	it('coalesces focus checks while an update check is in flight', async () => {
		vi.useFakeTimers();
		let resolveCheck!: (value: boolean) => void;
		const pendingCheck = new Promise<boolean>((resolve) => {
			resolveCheck = resolve;
		});
		checkForUpdate
			.mockImplementationOnce(() => pendingCheck)
			.mockResolvedValue(false);

		isStable.next(true);
		expect(checkForUpdate).toHaveBeenCalledOnce();

		vi.advanceTimersByTime(300_000);
		lifecycle.visibilityState = 'hidden';
		lifecycle.dispatchEvent(new Event('visibilitychange'));
		lifecycle.visibilityState = 'visible';
		lifecycle.dispatchEvent(new Event('visibilitychange'));
		expect(checkForUpdate).toHaveBeenCalledOnce();

		resolveCheck(false);
		await Promise.resolve();
		vi.advanceTimersByTime(300_000);
		lifecycle.defaultView.dispatchEvent(new Event('focus'));

		expect(checkForUpdate).toHaveBeenCalledTimes(2);
	});

	it('checks every five minutes without needing focus or visibility changes', async () => {
		vi.useFakeTimers();
		await vi.advanceTimersByTimeAsync(600_000);
		expect(checkForUpdate).not.toHaveBeenCalled();

		isStable.next(true);
		expect(checkForUpdate).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(299_999);
		expect(checkForUpdate).toHaveBeenCalledOnce();

		await vi.advanceTimersByTimeAsync(1);
		expect(checkForUpdate).toHaveBeenCalledTimes(2);

		await vi.advanceTimersByTimeAsync(300_000);
		expect(checkForUpdate).toHaveBeenCalledTimes(3);

		TestBed.resetTestingModule();
		await vi.advanceTimersByTimeAsync(300_000);
		expect(checkForUpdate).toHaveBeenCalledTimes(3);
	});

	it('coalesces focus and periodic checks into one check per interval', async () => {
		vi.useFakeTimers();
		isStable.next(true);
		expect(checkForUpdate).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(299_999);
		lifecycle.defaultView.dispatchEvent(new Event('focus'));
		expect(checkForUpdate).toHaveBeenCalledOnce();

		await vi.advanceTimersByTimeAsync(1);
		lifecycle.defaultView.dispatchEvent(new Event('focus'));
		expect(checkForUpdate).toHaveBeenCalledTimes(2);

		await vi.advanceTimersByTimeAsync(300_000);
		expect(checkForUpdate).toHaveBeenCalledTimes(3);
	});

	it('unsubscribes from update events when the service is destroyed', () => {
		TestBed.resetTestingModule();
		versionUpdates.next(readyEvent);
		isStable.next(true);

		expect(checkForUpdate).not.toHaveBeenCalled();
		expect(service.notice()).toBeNull();
	});

	it('does not subscribe or check when service workers are disabled', async () => {
		TestBed.resetTestingModule();
		const disabledVersionUpdates = new Subject<VersionEvent>();
		const disabledStable = new BehaviorSubject(true);
		const disabledCheck = vi.fn().mockResolvedValue(false);
		TestBed.configureTestingModule({
			providers: [
				{
					provide: SwUpdate,
					useValue: {
						isEnabled: false,
						versionUpdates: disabledVersionUpdates,
						unrecoverable: new Subject(),
						checkForUpdate: disabledCheck,
					},
				},
				{
					provide: ApplicationRef,
					useValue: { isStable: disabledStable.asObservable() },
				},
			],
		});
		const disabledService = TestBed.inject(AppUpdateService);
		disabledVersionUpdates.next(readyEvent);
		await Promise.resolve();

		expect(disabledService.isEnabled).toBe(false);
		expect(disabledService.notice()).toBeNull();
		expect(disabledCheck).not.toHaveBeenCalled();
	});

	it('remains safe when service-worker support is not provided', () => {
		TestBed.resetTestingModule();
		const unavailableStable = new BehaviorSubject(false);
		TestBed.configureTestingModule({
			providers: [
				{
					provide: ApplicationRef,
					useValue: { isStable: unavailableStable.asObservable() },
				},
			],
		});

		const unavailableService = TestBed.inject(AppUpdateService);
		unavailableStable.next(true);

		expect(unavailableService.isEnabled).toBe(false);
		expect(unavailableService.notice()).toBeNull();
	});

	it.each(['dismiss', 'reload'] as const)(
		'clears the notice on %s and reloads only by request',
		(action) => {
			versionUpdates.next(readyEvent);
			service[action]();
			expect(reload).toHaveBeenCalledTimes(action === 'reload' ? 1 : 0);

			expect(service.notice()).toBeNull();
			expect(checkForUpdate).not.toHaveBeenCalled();
		},
	);
});
