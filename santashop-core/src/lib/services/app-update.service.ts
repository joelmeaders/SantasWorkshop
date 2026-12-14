import { DOCUMENT } from '@angular/common';
import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import {
	EMPTY, catchError, defer, exhaustMap, filter, fromEvent, interval, merge, startWith,
	switchMap, take, throttleTime,
} from 'rxjs';

const UPDATE_CHECK_INTERVAL_MS = 300_000;

export type AppUpdateNotice = 'ready' | 'failed' | 'unrecoverable' | null;

@Injectable({ providedIn: 'root' })
export class AppUpdateService {
	private readonly document = inject(DOCUMENT);
	private readonly updates = inject(SwUpdate, { optional: true });
	private readonly noticeState = signal<AppUpdateNotice>(null);
	private readyVersionHash?: string;

	public readonly isEnabled = this.updates?.isEnabled ?? false;
	public readonly notice = this.noticeState.asReadonly();

	constructor() {
		const updates = this.updates;
		if (!updates?.isEnabled) return;

		updates.versionUpdates.pipe(takeUntilDestroyed()).subscribe((event) => {
			if (event.type === 'VERSION_READY' && event.latestVersion.hash !== this.readyVersionHash) {
				this.readyVersionHash = event.latestVersion.hash;
				this.noticeState.set('ready');
			} else if (event.type === 'VERSION_INSTALLATION_FAILED') {
				this.reportFailure();
			}
		});
		updates.unrecoverable.pipe(takeUntilDestroyed()).subscribe(() => this.noticeState.set('unrecoverable'));

		const window = this.document.defaultView;
		if (!window) return;
		const checks = merge(
			interval(UPDATE_CHECK_INTERVAL_MS),
			fromEvent(window, 'focus'),
			fromEvent(this.document, 'visibilitychange').pipe(filter(() => this.document.visibilityState !== 'hidden')),
		);
		inject(ApplicationRef).isStable.pipe(
			filter(Boolean), take(1),
			switchMap(() => checks.pipe(startWith(undefined))),
			throttleTime(UPDATE_CHECK_INTERVAL_MS, undefined, { leading: true, trailing: true }),
			exhaustMap(() => defer(() => updates.checkForUpdate()).pipe(
				catchError(() => {
					this.reportFailure();
					return EMPTY;
				}),
			)),
			takeUntilDestroyed(),
		).subscribe();
	}

	private reportFailure(): void {
		this.noticeState.update((current) => current ?? 'failed');
	}

	public dismiss(): void {
		this.noticeState.set(null);
	}

	public reload(): void {
		this.dismiss();
		this.document.defaultView?.location.reload();
	}
}
