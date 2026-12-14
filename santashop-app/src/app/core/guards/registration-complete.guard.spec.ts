import { Injector } from '@angular/core';
import { Router } from '@angular/router';
import fc from 'fast-check';
import { firstValueFrom, from } from 'rxjs';
import { expect, it } from 'vitest';
import { PreRegistrationService } from '../services/pre-registration.service';
import { RegistrationCompleteGuard } from './registration-complete.guard';
import { RegistrationIncompleteGuard } from './registration-incomplete.guard';

it('routes parent and child requests by the first resolved registration state', async () => {
	await fc.assert(
		fc.asyncProperty(
			fc.array(fc.boolean(), { minLength: 1, maxLength: 10 }),
			async (states) => {
				const injector = Injector.create({
					providers: [
						RegistrationCompleteGuard,
						RegistrationIncompleteGuard,
						{
							provide: PreRegistrationService,
							useValue: {
								registrationCompleteResolved$: from(states),
							},
						},
						{
							provide: Router,
							useValue: {
								parseUrl: (url: string): string => url,
							},
						},
					],
				});
				const editing = injector.get(RegistrationCompleteGuard);
				const ticket = injector.get(RegistrationIncompleteGuard);
				for (const method of [
					'canActivate',
					'canActivateChild',
				] as const) {
					expect(await firstValueFrom(editing[method]())).toBe(
						states[0] ? 'pre-registration/confirmation' : true,
					);
					expect(await firstValueFrom(ticket[method]())).toBe(
						states[0] ? true : 'pre-registration/overview',
					);
				}
			},
		),
		{
			seed: 20261213,
			numRuns: 20,
			examples: [[[true, false]], [[false, true]]],
		},
	);
});
