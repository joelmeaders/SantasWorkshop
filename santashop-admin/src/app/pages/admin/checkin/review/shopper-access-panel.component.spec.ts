import {
	createComponentWithoutTemplate,
	type ComponentInputs,
} from '../../../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import { AlertController } from '@ionic/angular/standalone';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ShopperAccessPanelComponent } from './shopper-access-panel.component';

describe('Shopper access panel', () => {
	const update = vi.fn();
	const createAlert = vi.fn();
	const read = vi.fn();

	beforeEach(() => {
		vi.resetAllMocks();
		update.mockResolvedValue({ data: true });
		read.mockResolvedValue({ data: { disabled: false, audit: null } });
		TestBed.configureTestingModule({
			imports: [ShopperAccessPanelComponent],
			providers: [
				{ provide: AlertController, useValue: { create: createAlert } },
				{
					provide: FunctionsWrapper,
					useValue: {
						callableWrapper: (name: string) =>
							name === 'callableGetShopperAccess' ? read : update,
					},
				},
			],
		});
	});

	async function loadShopper(
		disabled = false,
	): Promise<ComponentInputs<ShopperAccessPanelComponent>> {
		read.mockResolvedValue({ data: { disabled, audit: null } });
		const fixture = createComponentWithoutTemplate(
			ShopperAccessPanelComponent,
		);
		fixture.setInput('uid', 'shopper-1');
		fixture.setInput('canManageAccess', true);
		TestBed.tick();
		await vi.waitFor(() =>
			expect(fixture.instance.access()?.kind).toBe('ready'),
		);
		return fixture;
	}

	it('blocks changes while status is unknown and recovers with the latest audit record', async () => {
		const { instance: shopper } = await loadShopper();
		read.mockRejectedValueOnce(new Error('offline'));
		shopper.loadAgain();
		await vi.waitFor(() => expect(shopper.access()?.kind).toBe('error'));
		await shopper.changeAccess(true);
		expect(createAlert).not.toHaveBeenCalled();
		const updatedAt = '2026-11-28T17:00:00Z';
		for (const [reason, label] of [
			['duplicate-registration', 'Duplicate registration'],
			[
				'both-parents-registered-same-children',
				'Same children registered by both parents',
			],
		]) {
			read.mockResolvedValueOnce({
				data: { disabled: true, audit: { reason, updatedAt } },
			});
			shopper.loadAgain();
			await vi.waitFor(() =>
				expect(shopper.access()).toMatchObject({
					disabled: true,
					reason: label,
					updatedAt: new Date(updatedAt),
				}),
			);
		}
		expect(update).not.toHaveBeenCalled();
	});
	it('requires a fresh confirmation if access is being rechecked', async () => {
		const { instance: shopper } = await loadShopper(true);
		read.mockRejectedValueOnce(new Error('offline'));
		createAlert.mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: async () => {
				shopper.loadAgain();
				return { role: 'confirm' };
			},
		});
		await shopper.changeAccess(false);
		expect(update).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(shopper.access()?.kind).toBe('error'));
		expect(shopper.busy()).toBe(false);
	});

	it('requires an allowed reason and updates only the selected shopper account', async () => {
		const fixture = await loadShopper();
		expect(read).toHaveBeenCalledWith({ uid: 'shopper-1' });
		createAlert.mockImplementation(({ buttons }) =>
			Promise.resolve({
				present: () => Promise.resolve(),
				onDidDismiss: () => {
					expect(buttons[1].handler(undefined)).toBe(false);
					expect(buttons[1].handler('both-parents-registered-same-children')).toBe(false);
					expect(buttons[1].handler('duplicate-registration')).toBe(
						true,
					);
					return Promise.resolve({ role: 'confirm' });
				},
			}),
		);

		await fixture.instance.changeAccess(true);
		expect(update).toHaveBeenCalledExactlyOnceWith({
			uid: 'shopper-1',
			disabled: true,
			reason: 'duplicate-registration',
		});
	});

	it('only restores the same shopper with current permission and confirmation', async () => {
		const fixture = await loadShopper(true);
		const shopper = fixture.instance;
		let approved = false;
		let allowed = true;
		let uid = 'shopper-1';
		createAlert.mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: async () => {
				fixture.setInput('uid', uid);
				fixture.setInput('canManageAccess', allowed);
				return { role: approved ? 'confirm' : 'cancel' };
			},
		});
		await shopper.changeAccess(false);
		expect(update).not.toHaveBeenCalled();
		approved = true;
		update.mockRejectedValueOnce(new Error('offline'));
		await shopper.changeAccess(false);
		expect(shopper.failedUid()).toBe(uid);
		await shopper.changeAccess(false);
		expect(shopper.failedUid()).toBeUndefined();
		expect(update).toHaveBeenLastCalledWith({ uid, disabled: false });
		expect(update).toHaveBeenCalledTimes(2);
		uid = 'shopper-2';
		allowed = false;
		await shopper.changeAccess(false);
		expect(update).toHaveBeenCalledTimes(2);
	});
});
