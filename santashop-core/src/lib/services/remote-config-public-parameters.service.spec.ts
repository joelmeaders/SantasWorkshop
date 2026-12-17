import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPublicParameters, type PublicParameters, type WaitingListSettings } from '@santashop/models';
import { PUBLIC_PARAMETERS_RUNTIME, RemoteConfigPublicParametersSource, provideRemoteConfigPublicParameters, type PublicParametersRuntime } from './remote-config-public-parameters.service';

describe('RemoteConfigPublicParametersSource', () => {
	let runtime: PublicParametersRuntime;
	let update: (settings: unknown) => void;
	let listenerError: (error: unknown) => void;
	let source: RemoteConfigPublicParametersSource;
	const unsubscribe = vi.fn();
	const changed = (): PublicParameters => ({ ...createDefaultPublicParameters(), messageEn: 'Maintenance notice' });
	const settle = async (): Promise<void> => { for (let index = 0; index < 8; index++) await Promise.resolve(); };
	const lifecycle = Object.assign(new EventTarget(), { visibilityState: 'visible', defaultView: new EventTarget() });
	const setVisibility = (state: DocumentVisibilityState): void => {
		lifecycle.visibilityState = state;
		lifecycle.dispatchEvent(new Event('visibilitychange'));
	};
	const start = async (): Promise<void> => {
		TestBed.configureTestingModule({ providers: [
			{ provide: DOCUMENT, useValue: lifecycle },
			...provideRemoteConfigPublicParameters({ useEmulator: false }),
			{ provide: PUBLIC_PARAMETERS_RUNTIME, useValue: runtime },
		] });
		source = TestBed.inject(RemoteConfigPublicParametersSource);
		await settle();
	};
	beforeEach(() => {
		vi.useFakeTimers();
		lifecycle.visibilityState = 'visible';
		unsubscribe.mockReset();
		runtime = {
			local: false,
			initialize: vi.fn().mockResolvedValue(undefined),
			refresh: vi.fn().mockResolvedValue(createDefaultPublicParameters()),
			listen: vi.fn((next, error): (() => void) => { update = next; listenerError = error; return unsubscribe; }),
		};
	});
	afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); vi.restoreAllMocks(); });

	it('provides release defaults immediately while initialization is pending', async () => {
		runtime.initialize = vi.fn(() => new Promise(() => undefined));
		await start();
		expect(source.publicParameters()).toEqual(createDefaultPublicParameters());
		expect(runtime.refresh).not.toHaveBeenCalled();
	});

	it('uses activated cache while the first network read is pending', async () => {
		runtime.initialize = vi.fn().mockResolvedValue(changed());
		runtime.refresh = vi.fn(() => new Promise(() => undefined));
		await start();
		expect(source.publicParameters()).toEqual(changed());
		expect(source.status().source).toBe('remote');
		expect(source.startupSettled()).toBe(false);
	});

	it('keeps release defaults available while the startup fetch is pending', async () => {
		runtime.refresh = vi.fn(() => new Promise(() => undefined));
		await start();
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		expect(source.publicParameters()).toEqual(createDefaultPublicParameters());
		expect(source.status().refreshing).toBe(true);
	});

	it('retries the startup fetch once after exactly two seconds and accepts success', async () => {
		runtime.refresh = vi.fn()
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce(changed());
		await start();
		expect(runtime.refresh).toHaveBeenNthCalledWith(1, false, 3_000);
		expect(source.startupSettled()).toBe(false);
		await vi.advanceTimersByTimeAsync(1_999);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		await settle();
		expect(runtime.refresh).toHaveBeenNthCalledWith(2, false, 3_000);
		expect(source.startupSettled()).toBe(true);
		expect(source.publicParameters()).toEqual(changed());
		expect(source.status().error).toBeUndefined();
	});

	it('does not repeat the startup fetch when the stream recovers during the wait', async () => {
		runtime.refresh = vi.fn().mockRejectedValue(new Error('offline'));
		await start();
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		update(changed());
		expect(source.publicParameters()).toEqual(changed());
		expect(source.status().error).toBeUndefined();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
	});

	it('keeps backoff when the second startup fetch fails after a stream update', async () => {
		let rejectSecond: (error: Error) => void = (): void => undefined;
		runtime.refresh = vi.fn()
			.mockRejectedValueOnce(new Error('offline'))
			.mockImplementationOnce(() => new Promise((_, reject) => { rejectSecond = reject; }))
			.mockRejectedValue(new Error('later offline'));
		await start();
		await vi.advanceTimersByTimeAsync(2_000);
		await settle();
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		update(changed());
		rejectSecond(new Error('second offline'));
		await settle();
		expect(source.status().error).toBe('second offline');
		await vi.advanceTimersByTimeAsync(9_999);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(runtime.refresh).toHaveBeenCalledTimes(3);
	});

	it('enters normal backoff after both startup attempts fail', async () => {
		runtime.refresh = vi.fn().mockRejectedValue(new Error('offline'));
		await start();
		await vi.advanceTimersByTimeAsync(2_000);
		await settle();
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		expect(source.publicParameters()).toEqual(createDefaultPublicParameters());
		expect(source.status().error).toBe('offline');
		await vi.advanceTimersByTimeAsync(29_999);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(runtime.refresh).toHaveBeenCalledTimes(3);
	});

	it('accepts immediate updates and rejects malformed updates without replacing valid settings', async () => {
		await start();
		update(changed());
		expect(source.publicParameters()).toEqual(changed());
		update({ maintenanceModeEnabled: true });
		expect(source.publicParameters()).toEqual(changed());
		expect(source.status().error).toBeTruthy();
		expect(runtime.listen).toHaveBeenCalledTimes(1);
	});

	it('reads waiting-list flags through the same listener without changing the public settings schema', async () => {
		runtime.readWaitingList = vi
			.fn()
			.mockReturnValue({ joiningEnabled: true, emailSendingEnabled: false });
		await start();
		expect(source.waitingListSettings()).toEqual({ joiningEnabled: true, emailSendingEnabled: false });
		expect(source.publicParameters()).toEqual(createDefaultPublicParameters());
		runtime.readWaitingList = vi
			.fn()
			.mockReturnValue({ joiningEnabled: 'invalid' });
		update(changed());
		expect(source.waitingListSettings()).toEqual({
			joiningEnabled: false,
			emailSendingEnabled: false,
		});
		expect(source.publicParameters()).toEqual(changed());
		expect(source.status().error).toBeUndefined();
		expect(runtime.listen).toHaveBeenCalledTimes(1);
	});

	it('retains consent and message identity until settings actually change, then stops listening on teardown', async () => {
		runtime.readWaitingList = (): WaitingListSettings => ({ joiningEnabled: true, emailSendingEnabled: false });
		await start();
		update(changed());
		const settings = source.publicParameters();
		const flags = source.waitingListSettings();
		update(changed());
		expect(source.publicParameters()).toBe(settings);
		expect(source.waitingListSettings()).toBe(flags);
		runtime.readWaitingList = (): WaitingListSettings => ({ ...flags, joiningEnabled: false });
		update(changed());
		expect(source.waitingListSettings().joiningEnabled).toBe(false);

		TestBed.resetTestingModule();
		update(createDefaultPublicParameters());
		expect(source.publicParameters()).toBe(settings);
	});

	it('defaults waiting-list flags to disabled for older configuration providers', async () => {
		await start();
		expect(source.waitingListSettings()).toEqual({
			joiningEnabled: false,
			emailSendingEnabled: false,
		});
		expect(source.publicParameters()).toEqual(createDefaultPublicParameters());
	});

	it('retries failed reads after startup at 30, 60, then 300 seconds and retains settings', async () => {
		runtime.initialize = vi.fn().mockResolvedValue(changed());
		runtime.refresh = vi.fn().mockRejectedValue(new Error('offline'));
		await start();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		for (const [index, delay] of [30_000, 60_000, 300_000].entries()) {
			await vi.advanceTimersByTimeAsync(delay - 1);
			expect(runtime.refresh).toHaveBeenCalledTimes(index + 2);
			await vi.advanceTimersByTimeAsync(1);
			expect(runtime.refresh).toHaveBeenCalledTimes(index + 3);
		}
		expect(source.publicParameters()).toEqual(changed());
	});

	it('suspends retries while hidden and recovers on return to the foreground', async () => {
		runtime.refresh = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(changed());
		await start();
		setVisibility('hidden');
		await vi.advanceTimersByTimeAsync(120_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		setVisibility('visible');
		await settle();
		expect(source.publicParameters()).toEqual(changed());
		expect(source.status().error).toBeUndefined();
	});

	it('does not start the startup retry when the first fetch fails while hidden', async () => {
		let rejectFirst: (error: Error) => void = (): void => undefined;
		runtime.refresh = vi.fn()
			.mockImplementationOnce(() => new Promise((_, reject) => { rejectFirst = reject; }))
			.mockResolvedValue(changed());
		await start();
		setVisibility('hidden');
		rejectFirst(new Error('offline'));
		await settle();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		setVisibility('visible');
		await settle();
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(9_999);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
	});

	it('coalesces lifecycle requests and limits healthy refreshes to once per minute', async () => {
		await start();
		lifecycle.defaultView.dispatchEvent(new Event('online'));
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		let resolve: (value: unknown) => void = (): void => undefined;
		runtime.refresh = vi.fn(() => new Promise((done) => { resolve = done; }));
		await vi.advanceTimersByTimeAsync(60_000);
		const first = source.refresh();
		expect(source.refresh()).toBe(first);
		lifecycle.defaultView.dispatchEvent(new Event('online'));
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		resolve(changed());
		await first;
		expect(source.publicParameters()).toEqual(changed());
	});

	it('cleans up listener, retry timers and lifecycle handlers', async () => {
		await start();
		listenerError(new Error('disconnected'));
		source.ngOnDestroy();
		await vi.advanceTimersByTimeAsync(300_000);
		lifecycle.defaultView.dispatchEvent(new Event('online'));
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		expect(unsubscribe).toHaveBeenCalledTimes(1);
	});

	it('does not run the startup retry after destroy', async () => {
		runtime.refresh = vi.fn().mockRejectedValue(new Error('offline'));
		await start();
		source.ngOnDestroy();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
	});

	it('forces fallback fetches after a stream error until a real-time update succeeds', async () => {
		await start();
		listenerError(new Error('Stream stopped'));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		expect(runtime.refresh).toHaveBeenNthCalledWith(2, true);
		expect(source.status().error).toBe('Stream stopped');
		await vi.advanceTimersByTimeAsync(59_999);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(runtime.refresh).toHaveBeenCalledTimes(3);
		expect(runtime.refresh).toHaveBeenNthCalledWith(3, true);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(4);
		update(changed());
		expect(source.status().error).toBeUndefined();
		await vi.advanceTimersByTimeAsync(120_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(6);
		expect(runtime.refresh).toHaveBeenNthCalledWith(5, true);
		expect(runtime.refresh).toHaveBeenNthCalledWith(6, true);
		expect(runtime.listen).toHaveBeenCalledTimes(1);
	});

	it('uses a visible watchdog when the real-time stream stays open without updates', async () => {
		await start();
		runtime.refresh = vi.fn().mockResolvedValue(changed());
		await vi.advanceTimersByTimeAsync(59_999);
		expect(runtime.refresh).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		await settle();
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		expect(runtime.refresh).toHaveBeenNthCalledWith(1, true);
		expect(source.publicParameters()).toEqual(changed());
	});

	it('does not let the watchdog bypass degraded-stream retry backoff', async () => {
		runtime.refresh = vi.fn().mockRejectedValue(new Error('offline'));
		await start();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(29_999);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(runtime.refresh).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(20_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(3);
	});

	it('pauses the visible watchdog while hidden and resumes it when visible', async () => {
		await start();
		setVisibility('hidden');
		await vi.advanceTimersByTimeAsync(120_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
		setVisibility('visible');
		await settle();
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
	});

	it('suspends degraded-stream fallback while hidden and resumes it when visible', async () => {
		await start();
		listenerError(new Error('Stream stopped'));
		await vi.advanceTimersByTimeAsync(10_000);
		setVisibility('hidden');
		await vi.advanceTimersByTimeAsync(120_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(2);
		setVisibility('visible');
		await settle();
		expect(runtime.refresh).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(4);
	});

	it('polls only the explicit local adapter for emulator updates', async () => {
		runtime = { ...runtime, local: true, initialize: vi.fn().mockResolvedValue(changed()) };
		await start();
		expect(source.status().source).toBe('local');
		expect(runtime.refresh).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1_000);
		expect(runtime.refresh).toHaveBeenCalledTimes(1);
	});

	it('keeps defaults when initialization fails and retries without registering duplicate listeners', async () => {
		runtime.initialize = vi.fn().mockRejectedValueOnce(new Error('Storage unavailable')).mockResolvedValue(changed());
		await start();
		expect(source.publicParameters()).toEqual(createDefaultPublicParameters());
		expect(source.status().error).toBe('Storage unavailable');
		expect(runtime.listen).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(runtime.listen).toHaveBeenCalledTimes(1);
		expect(source.status().error).toBeUndefined();
	});

	it('constructs the emulator runtime without a Firebase app or any remote SDK initialization', async () => {
		const readLocal = vi.fn().mockResolvedValue(changed());
		TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: lifecycle }, ...provideRemoteConfigPublicParameters({ useEmulator: true, readLocal, readLocalWaitingList: async () => null })] });
		const localSource = TestBed.inject(RemoteConfigPublicParametersSource);
		await settle();
		expect(readLocal).toHaveBeenCalledTimes(1);
		expect(localSource.publicParameters()).toEqual(changed());
		expect(TestBed.inject(PUBLIC_PARAMETERS_RUNTIME).readWaitingList?.()).toEqual({ joiningEnabled: false, emailSendingEnabled: false });
	});
});
