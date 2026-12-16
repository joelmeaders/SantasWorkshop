import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, map } from 'rxjs';
import { AuthService } from '@santashop/core/admin';
import {
	type ResolveRegistrationScanRequest,
	type ResolveRegistrationScanResult,
} from '@santashop/models';

import { scanDate } from '../helpers/scan-date';
import { AdminCallables } from './admin-callables';

function deserializeCallableTimestamps(value: unknown): unknown {
	if (!value || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map(deserializeCallableTimestamps);
	return scanDate(value) ?? Object.fromEntries(
		Object.entries(value).map(([key, entry]) => [key, deserializeCallableTimestamps(entry)]),
	);
}

@Injectable({ providedIn: 'root' })
export class RegistrationScanService extends AdminCallables {
	private readonly auth = inject(AuthService);
	private identityVersion = 0;
	constructor() {
		super();
		this.auth.uid$
			.pipe(takeUntilDestroyed())
			.subscribe(() => this.identityVersion++);
	}

	public async resolve(
		request: ResolveRegistrationScanRequest,
	): Promise<ResolveRegistrationScanResult> {
		const { uid, version } = await firstValueFrom(
			this.auth.uid$.pipe(
				map((uid) => ({ uid, version: this.identityVersion })),
			),
		);
		if (!uid || version !== this.identityVersion)
			throw new Error('Sign in before scanning a registration.');
		const data = await this.invoke<ResolveRegistrationScanRequest, ResolveRegistrationScanResult>(
			'resolveRegistrationScan', request,
		);
		if (version !== this.identityVersion)
			throw new Error('The signed-in account changed during the scan.');
		return deserializeCallableTimestamps(data) as ResolveRegistrationScanResult;
	}
}
