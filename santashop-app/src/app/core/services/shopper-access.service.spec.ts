import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { AuthService, FunctionsWrapper } from '@santashop/core/customer';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShopperAccessService } from './shopper-access.service';

describe('ShopperAccessService', () => {
	const status = vi.fn();
	const logout = vi.fn();
	const present = vi.fn();
	const create = vi.fn();
	const currentUser$ = new BehaviorSubject<{ uid: string } | null>(null);
	let service: ShopperAccessService;

	beforeEach(() => {
		vi.resetAllMocks();
		currentUser$.next({ uid: 'synthetic-shopper' });
		create.mockResolvedValue({ present });
		TestBed.configureTestingModule({
			providers: [
				{ provide: AuthService, useValue: { currentUser$, logout } },
				{
					provide: FunctionsWrapper,
					useValue: { callableWrapper: (): typeof status => status },
				},
				{ provide: ModalController, useValue: { create } },
			],
		});
		service = TestBed.inject(ShopperAccessService);
	});

	it('restricts only the current disabled shopper and coalesces simultaneous notices', async () => {
		const uid = 'synthetic-shopper';
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				async (disabled, hasActiveRegistration, sameUser) => {
					vi.clearAllMocks();
					currentUser$.next({ uid });
					const data = { disabled, hasActiveRegistration };
					status.mockImplementation(async () => {
						if (!sameUser)
							currentUser$.next({ uid: 'different-shopper' });
						return { data };
					});
					expect(await service.verify(uid)).toBe(
						sameUser && !disabled,
					);
					const restricted = sameUser && disabled;
					if (restricted) {
						expect(logout).toHaveBeenCalledWith(false);
						expect(create).toHaveBeenCalledWith(
							expect.objectContaining({
								componentProps: { hasActiveRegistration },
							}),
						);
					}
					expect(present).toHaveBeenCalledTimes(Number(restricted));
					const live = (): Promise<boolean> =>
						service.handleLiveRestriction(uid, data);
					expect(await Promise.all([live(), live()])).toEqual([
						restricted,
						restricted,
					]);
					for (const action of [logout, create, present])
						expect(action).toHaveBeenCalledTimes(
							restricted ? 2 : 0,
						);
				},
			),
			{ seed: 20261213, numRuns: 24 },
		);
	});
});
