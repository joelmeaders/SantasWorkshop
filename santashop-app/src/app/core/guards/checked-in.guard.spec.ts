import { Injector } from '@angular/core';
import fc from 'fast-check';
import { from, lastValueFrom, toArray } from 'rxjs';
import { expect, it } from 'vitest';
import { CheckinService } from '../services/checkin.service';
import { CheckedInGuard } from './checked-in.guard';

it('denies parent and child access whenever the shopper is checked in', async () => {
	await fc.assert(
		fc.asyncProperty(
			fc.array(fc.boolean(), { minLength: 1 }),
			async (states) => {
				const guard = Injector.create({
					providers: [
						CheckedInGuard,
						{
							provide: CheckinService,
							useValue: { hasCheckIn$: from(states) },
						},
					],
				}).get(CheckedInGuard);
				for (const method of [
					'canActivate',
					'canActivateChild',
				] as const) {
					const decisions = guard[method]({} as never, {} as never);
					expect(
						await lastValueFrom(decisions.pipe(toArray())),
					).toEqual(states.map((checked) => !checked));
				}
			},
		),
		{ seed: 20261213, numRuns: 20 },
	);
});
