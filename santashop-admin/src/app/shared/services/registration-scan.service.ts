import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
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

	public async resolve(
		request: ResolveRegistrationScanRequest,
	): Promise<ResolveRegistrationScanResult> {
		const session = await firstValueFrom(this.auth.session$);
		if (!session.uid || session !== this.auth.session())
			throw new Error('Sign in before scanning a registration.');
		const data = await this.invoke<ResolveRegistrationScanRequest, ResolveRegistrationScanResult>(
			'resolveRegistrationScan', request,
		);
		if (session !== this.auth.session())
			throw new Error('The signed-in account changed during the scan.');
		return deserializeCallableTimestamps(data) as ResolveRegistrationScanResult;
	}
}
