import { signal, Injector } from '@angular/core';
import { expect, it } from 'vitest';
import { CheckinService } from '../services/checkin.service';
import { CheckedInGuard } from './checked-in.guard';

it('denies parent and child access whenever the shopper is checked in', () => {
	const hasCheckIn = signal(false);
	const guard = Injector.create({
		providers: [CheckedInGuard, { provide: CheckinService, useValue: { hasCheckIn } }],
	}).get(CheckedInGuard);
	for (const checked of [false, true, false]) {
		hasCheckIn.set(checked);
		expect(guard.canActivate()).toBe(!checked);
		expect(guard.canActivateChild()).toBe(!checked);
	}
});
