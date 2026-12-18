import { signal } from '@angular/core';
import { ModalController } from '@santashop/core/ui';
import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { AuthService, FunctionsWrapper } from '@santashop/core/customer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShopperAccessService } from './shopper-access.service';

describe('ShopperAccessService', () => {
	const status = vi.fn();
	const logout = vi.fn();
	const present = vi.fn();
	const create = vi.fn();
	const currentUser = signal<{ uid: string } | null>(null);
	let service: ShopperAccessService;

	beforeEach(() => {
		vi.resetAllMocks();
		currentUser.set({ uid: 'synthetic-shopper' });
		create.mockResolvedValue({ present });
		TestBed.configureTestingModule({
			providers: [
				{ provide: AuthService, useValue: { currentUser, logout } },
				{
					provide: FunctionsWrapper,
					useValue: { callableWrapper: (): typeof status => status },
				},
				{ provide: ModalController, useValue: { create } },
			],
		});
		service = TestBed.inject(ShopperAccessService);
	});

	it('does not open a disabled-account notice over a replacement shopper', async () => {
		logout.mockImplementationOnce(() => currentUser.set({ uid: 'replacement' }));
		status.mockResolvedValueOnce({ data: { disabled: true, hasActiveRegistration: false } });
		expect(await service.verify('synthetic-shopper')).toBe(false);
		expect(create).not.toHaveBeenCalled();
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
					currentUser.set({ uid });
					const data = { disabled, hasActiveRegistration };
					status.mockImplementation(async () => {
						if (!sameUser)
							currentUser.set({ uid: 'different-shopper' });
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
