import { DOCUMENT } from '@angular/common';
import { inject, Injectable, InjectionToken, OnDestroy, Provider } from '@angular/core';
import {
	createDefaultPublicParameters, defaultWaitingListSettings, parsePublicParameters, parsePublicParametersJson,
	parseWaitingListSettings, PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY, PUBLIC_PARAMETERS_RETRY_DELAYS_MS,
	WAITING_LIST_REMOTE_CONFIG_KEY, type PublicParameters, type PublicParametersStatus, type WaitingListSettings,
} from '@santashop/models';
import type { RemoteConfig } from 'firebase/remote-config';
import { BehaviorSubject, distinctUntilChanged, ReplaySubject } from 'rxjs';
import { FIREBASE_APP, PUBLIC_PARAMETERS_SOURCE, type PublicParametersSource } from '../tokens';

export interface RemoteConfigPublicParametersOptions {
	useEmulator: boolean;
	/** Reads the explicit emulator fixture. Must not read a deployed database. */
	readLocal?: () => Promise<unknown>;
	readLocalWaitingList?: () => Promise<unknown>;
}

export interface PublicParametersRuntime {
	readWaitingList?(): WaitingListSettings;
	readonly local: boolean;
	initialize(): Promise<unknown>;
	refresh(force?: boolean, fetchTimeoutMillis?: number): Promise<unknown>;
	listen(next: (settings: unknown) => void, error: (error: unknown) => void): () => void;
}

const OPTIONS = new InjectionToken<RemoteConfigPublicParametersOptions>('remote-config-public-parameters-options');
const REMOTE_INTERVAL = 60_000;
const LOCAL_INTERVAL = 1_000;
const STARTUP_FETCH_TIMEOUT_MS = 3_000;
const STARTUP_RETRY_DELAY_MS = 2_000;
const noop = (): void => undefined;

function localRuntime({ readLocal, readLocalWaitingList }: RemoteConfigPublicParametersOptions): PublicParametersRuntime {
	if (!readLocal) throw new Error('An emulator settings reader is required.');
	let waitingList = defaultWaitingListSettings();
	const read = async (): Promise<unknown> => {
		const settings = await readLocal();
		try {
			waitingList = parseWaitingListSettings(await readLocalWaitingList?.());
		} catch {
			waitingList = defaultWaitingListSettings();
		}
		return settings;
	};
	return { local: true, initialize: read, refresh: read, readWaitingList: () => waitingList, listen: () => noop };
}

function remoteRuntime(): PublicParametersRuntime {
	const app = inject(FIREBASE_APP);
	let sdk: typeof import('firebase/remote-config');
	let remote: RemoteConfig;
	function readValue(key: string): string {
		if (!remote) throw new Error('Remote Config is unavailable.');
		const value = sdk.getValue(remote, key);
		if (value.getSource() !== 'remote') throw new Error('Remote settings are missing.');
		return value.asString();
	}
	const read = (): PublicParameters => parsePublicParametersJson(readValue(PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY));
	return {
		local: false,
		readWaitingList(): WaitingListSettings {
			try {
				return parseWaitingListSettings(JSON.parse(readValue(WAITING_LIST_REMOTE_CONFIG_KEY)) as unknown);
			} catch {
				return defaultWaitingListSettings();
			}
		},
		async initialize(): Promise<unknown> {
			// Keep the remote SDK out of the startup bundle and emulator sessions.
			sdk = await import('firebase/remote-config');
			if (!(await sdk.isSupported())) throw new Error('Remote Config is unsupported in this browser.');
			remote = sdk.getRemoteConfig(app);
			remote.settings.minimumFetchIntervalMillis = REMOTE_INTERVAL;
			remote.settings.fetchTimeoutMillis = 10_000;
			await sdk.ensureInitialized(remote);
			// A first visit has no activated value. The source already holds release defaults.
			try { return read(); } catch { return undefined; }
		},
		async refresh(force = false, timeout?: number): Promise<PublicParameters> {
			if (!remote) throw new Error('Remote Config is unavailable.');
			const { settings } = remote;
			const { minimumFetchIntervalMillis, fetchTimeoutMillis } = settings;
			if (force) settings.minimumFetchIntervalMillis = 0;
			if (timeout !== undefined) settings.fetchTimeoutMillis = timeout;
			try {
				await sdk.fetchAndActivate(remote);
			} finally {
				if (force) settings.minimumFetchIntervalMillis = minimumFetchIntervalMillis;
				if (timeout !== undefined) settings.fetchTimeoutMillis = fetchTimeoutMillis;
			}
			return read();
		},
		listen(next, error): () => void {
			if (!remote) return noop;
			return sdk.onConfigUpdate(remote, {
				next: (): void => { void sdk.activate(remote).then(() => next(read())).catch(error); },
				error,
				complete: (): void => error(new Error('Real-time settings updates stopped.')),
			});
		},
	};
}

export const PUBLIC_PARAMETERS_RUNTIME = new InjectionToken<PublicParametersRuntime>('public-parameters-runtime', {
	factory: (): PublicParametersRuntime => {
		const options = inject(OPTIONS);
		return options.useEmulator ? localRuntime(options) : remoteRuntime();
	},
});

export const provideRemoteConfigPublicParameters = (options: RemoteConfigPublicParametersOptions): Provider[] => [
	{ provide: OPTIONS, useValue: options },
	{
		provide: RemoteConfigPublicParametersSource,
		useFactory: (): RemoteConfigPublicParametersSource => {
			const source = new RemoteConfigPublicParametersSource();
			void source.refresh();
			return source;
		},
	},
	{ provide: PUBLIC_PARAMETERS_SOURCE, useExisting: RemoteConfigPublicParametersSource },
];

/** One source per application. A transient failure never replaces the last valid settings. */
@Injectable()
export class RemoteConfigPublicParametersSource implements PublicParametersSource, OnDestroy {
	private readonly runtime = inject(PUBLIC_PARAMETERS_RUNTIME);
	private readonly document = inject(DOCUMENT);
	private readonly settings = new BehaviorSubject(createDefaultPublicParameters());
	private readonly waitingList = new BehaviorSubject(defaultWaitingListSettings());
	private readonly status = new BehaviorSubject<PublicParametersStatus>({ source: 'defaults', refreshing: true });
	private readonly startup = new ReplaySubject<void>(1);
	public readonly status$ = this.status.asObservable();
	public readonly startupSettled$ = this.startup.asObservable();
	public readonly publicParameters$ = this.settings.asObservable().pipe(
		distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
	);
	public readonly waitingListSettings$ = this.waitingList.asObservable().pipe(
		distinctUntilChanged((a, b) => a.joiningEnabled === b.joiningEnabled && a.emailSendingEnabled === b.emailSendingEnabled),
	);

	private pending?: Promise<void>;
	private retryTimer?: ReturnType<typeof setTimeout>;
	private cancelStartupWait?: () => void;
	private watchdog?: ReturnType<typeof setInterval>;
	private localTimer?: ReturnType<typeof setInterval>;
	private unsubscribe?: () => void;
	private failures = 0;
	private streamError?: string;
	private lastAttempt = -Infinity;
	private destroyed = false;
	private initialized = false;

	constructor() {
		this.document.addEventListener('visibilitychange', this.lifecycle);
		this.document.defaultView?.addEventListener('online', this.lifecycle);
		this.document.defaultView?.addEventListener('focus', this.lifecycle);
	}

	private get visible(): boolean {
		return !this.destroyed && this.document.visibilityState !== 'hidden';
	}

	private readonly lifecycle = (): void => {
		if (!this.visible) return this.pause();
		void this.refresh();
		if (this.failures || this.streamError) this.scheduleRetry();
		this.watchStream();
	};

	private pause(): void {
		clearTimeout(this.retryTimer);
		clearInterval(this.watchdog);
		this.cancelStartupWait?.();
	}

	public refresh(): Promise<void> {
		if (this.destroyed) return Promise.resolve();
		if (this.pending !== undefined) return this.pending;
		if (Date.now() - this.lastAttempt < (this.runtime.local ? LOCAL_INTERVAL : REMOTE_INTERVAL))
			return Promise.resolve();
		return this.runRefresh();
	}

	private runRefresh(force = false): Promise<void> {
		this.pending ??= (this.initialized ? this.fetch(force) : this.start())
			.finally(() => { this.pending = undefined; });
		return this.pending;
	}

	private beginAttempt(): void {
		this.lastAttempt = Date.now();
		this.status.next({ ...this.status.value, refreshing: true });
	}

	private async start(): Promise<void> {
		this.beginAttempt();
		try {
			const cached = await this.runtime.initialize();
			if (this.destroyed) return;
			this.initialized = true;
			if (cached !== undefined) this.accept(cached);
			try {
				this.unsubscribe = this.runtime.listen(
					(value) => this.receiveUpdate(value),
					(error) => this.fail(error, true),
				);
			} catch (error) {
				this.fail(error, true);
			}
			if (this.runtime.local) {
				this.localTimer = setInterval(this.lifecycle, LOCAL_INTERVAL);
				return;
			}
			this.watchStream();
			await this.fetch(false, 'first');
			if (!this.visible || !this.failures || !(await this.waitForRetry())) return;
			// The live listener may have recovered during the wait.
			if (this.visible && this.failures) await this.fetch(false, 'second');
		} catch (error) {
			this.fail(error);
		} finally {
			if (!this.destroyed) this.startup.next();
			this.startup.complete();
		}
	}

	private waitForRetry(): Promise<boolean> {
		clearTimeout(this.retryTimer);
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				this.cancelStartupWait = undefined;
				resolve(true);
			}, STARTUP_RETRY_DELAY_MS);
			this.cancelStartupWait = (): void => {
				clearTimeout(timer);
				this.cancelStartupWait = undefined;
				resolve(false);
			};
		});
	}

	private async fetch(force: boolean, startup?: 'first' | 'second'): Promise<void> {
		this.beginAttempt();
		try {
			const value = startup
				? await this.runtime.refresh(false, STARTUP_FETCH_TIMEOUT_MS)
				: await this.runtime.refresh(force);
			if (!this.destroyed) this.accept(value);
		} catch (error) {
			this.fail(error, false, startup !== 'first' || this.failures > 0);
		}
	}

	private receiveUpdate(value: unknown): void {
		if (this.destroyed) return;
		try { this.accept(value, true); } catch (error) { this.fail(error, true); }
	}

	private accept(value: unknown, fromStream = false): void {
		try {
			this.waitingList.next(parseWaitingListSettings(this.runtime.readWaitingList?.()));
		} catch {
			this.waitingList.next(defaultWaitingListSettings());
		}
		const settings = parsePublicParameters(value);
		if (fromStream) this.streamError = undefined;
		this.settings.next(settings);
		this.failures = 0;
		clearTimeout(this.retryTimer);
		this.status.next({
			source: this.runtime.local ? 'local' : 'remote', refreshing: false, lastUpdatedAt: Date.now(),
			...(this.streamError ? { error: this.streamError } : {}),
		});
		// Only a real-time update confirms the stream recovered.
		if (this.streamError) this.scheduleRetry();
	}

	private fail(error: unknown, fromStream = false, schedule = true): void {
		if (this.destroyed) return;
		this.failures++;
		const message = error instanceof Error ? error.message : 'Settings refresh failed.';
		if (fromStream) this.streamError = message;
		this.status.next({ ...this.status.value, refreshing: false, error: message });
		if (schedule) this.scheduleRetry();
	}

	private scheduleRetry(): void {
		clearTimeout(this.retryTimer);
		if (!this.visible || this.cancelStartupWait) return;
		const delays = PUBLIC_PARAMETERS_RETRY_DELAYS_MS;
		const delay = this.failures
			? delays[Math.min(this.failures, delays.length) - 1]
			: Math.max(0, REMOTE_INTERVAL - (Date.now() - this.lastAttempt));
		this.retryTimer = setTimeout(() => {
			if (this.visible) void this.runRefresh(this.streamError !== undefined);
		}, delay);
	}

	private watchStream(): void {
		clearInterval(this.watchdog);
		if (!this.visible || this.runtime.local) return;
		this.watchdog = setInterval(() => {
			// Check a stalled stream without shortening degraded-stream backoff.
			if (this.visible && !this.failures && !this.streamError) void this.runRefresh(true);
		}, REMOTE_INTERVAL);
	}

	public ngOnDestroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		this.pause();
		clearInterval(this.localTimer);
		this.unsubscribe?.();
		this.document.removeEventListener('visibilitychange', this.lifecycle);
		this.document.defaultView?.removeEventListener('online', this.lifecycle);
		this.document.defaultView?.removeEventListener('focus', this.lifecycle);
		this.settings.complete();
		this.waitingList.complete();
		this.status.complete();
	}
}
