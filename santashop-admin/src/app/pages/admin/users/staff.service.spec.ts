import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular/standalone';
import { AuthService } from '@santashop/core/admin/firestore';
import type {
	CreateStaffUser,
	StaffAccount,
	StaffRole,
} from '@santashop/models';
import * as fc from 'fast-check';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	provideCallables,
	provideLoadingControllerMock,
} from '../../../../test-helpers';
import { AdminReadRepository } from '../../../shared/services/admin-read-repository.service';
import { StaffService } from './staff.service';
import { UsersPage } from './users.page';

describe('Staff accounts', () => {
	const staff: StaffAccount = {
		uid: 'staff-1',
		displayName: 'Team',
		emailAddress: 'staff@example.com',
		roles: ['checkin'],
		disabled: false,
		createdOn: new Date(0),
		updatedOn: new Date(0),
	};
	const isOwner$ = new BehaviorSubject(false);
	const readMany = vi.fn(),
		collection = vi.fn().mockReturnValue({ readMany });
	const create = vi.fn().mockResolvedValue({ data: 'staff-2' }),
		update = vi.fn().mockResolvedValue({ data: undefined }),
		remove = vi.fn().mockResolvedValue({ data: undefined });
	const editor = vi.fn(),
		alert = vi.fn();
	let page: UsersPage;
	beforeEach(() => {
		vi.clearAllMocks();
		isOwner$.next(false);
		readMany.mockReturnValue(of([staff]));
		const cancel = {
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'cancel' }),
		};
		editor.mockResolvedValue(cancel);
		alert.mockResolvedValue(cancel);
		TestBed.configureTestingModule({
			providers: [
				UsersPage,
				provideLoadingControllerMock(),
				{ provide: AuthService, useValue: { isOwner$ } },
				{ provide: AdminReadRepository, useValue: { collection } },
				{ provide: AlertController, useValue: { create: alert } },
				{ provide: ModalController, useValue: { create: editor } },
				provideCallables({
					callableCreateStaffUser: create,
					callableUpdateStaffUser: update,
					callableDeleteStaffUser: remove,
				}),
			],
		});
		page = TestBed.inject(UsersPage);
	});

	it('shares the protected account read and recovers on re-entry', () => {
		expect(page.staffAccounts()).toEqual([staff]);
		expect(collection).toHaveBeenCalledWith('staff');
		expect(readMany).toHaveBeenCalledExactlyOnceWith(
			expect.any(Array),
			'uid',
		);
		readMany.mockReturnValueOnce(throwError(() => new Error('offline')));
		page.refresh();
		expect(page.staffState().status).toBe('error');
		page.ionViewWillEnter();
		expect(page.staffState()).toEqual({
			status: 'ready',
			accounts: [staff],
		});
		expect(readMany).toHaveBeenCalledTimes(3);
	});

	it('requires an owner for any administrator or registration reviewer, even with other roles', async () => {
		const roles = fc.shuffledSubarray<StaffRole>([
			'admin',
			'registration-review',
			'checkin',
		]);
		await fc.assert(
			fc.asyncProperty(roles, fc.boolean(), async (roles, owner) => {
				isOwner$.next(owner);
				editor.mockClear();
				await page.editUser({ ...staff, roles });
				const allowed =
					owner || roles.every((role) => role === 'checkin');
				expect(editor).toHaveBeenCalledTimes(allowed ? 1 : 0);
				expect(update).not.toHaveBeenCalled();
			}),
			{
				seed: 20261213,
				numRuns: 24,
				examples: [
					[['admin', 'checkin'], false],
					[['registration-review'], false],
					[['admin'], true],
				],
			},
		);
	});

	it('does not apply an editor result to another staff account or after losing owner access', async () => {
		const other = { ...staff, uid: 'other' };
		const opened = { ...staff, roles: ['admin' as const] };
		for (const reply of [other, opened]) {
			isOwner$.next(true);
			editor.mockResolvedValueOnce({
				present: vi.fn(),
				onDidDismiss: async () => {
					if (reply === opened) isOwner$.next(false);
					return { role: 'update', data: reply };
				},
			});
			await page.editUser(opened);
		}
		expect(update).not.toHaveBeenCalled();
	});

	it('routes confirmed changes to the matching callable, refreshing only after success', async () => {
		const data: CreateStaffUser = {
			displayName: 'New',
			emailAddress: 'new@example.com',
			roles: ['checkin'],
			password: 'Password123!',
		};
		await expect(
			TestBed.inject(StaffService).createStaffUser(data),
		).resolves.toBe('staff-2');
		const edit = { uid: staff.uid, disabled: true };
		const reply = (role: string, data?: unknown): object => ({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role, data }),
		});
		editor
			.mockResolvedValueOnce(reply('create', data))
			.mockResolvedValueOnce(reply('update', edit));
		await page.addUser();
		await page.editUser(staff);
		expect(create).toHaveBeenCalledTimes(2);
		expect(create).toHaveBeenCalledWith(data);
		expect(update).toHaveBeenCalledExactlyOnceWith(edit);
		await page.deleteUser(staff);
		expect(remove).not.toHaveBeenCalled();
		alert.mockResolvedValueOnce(reply('destructive'));
		await page.deleteUser(staff);
		expect(remove).toHaveBeenCalledExactlyOnceWith({ uid: staff.uid });
		expect(readMany).toHaveBeenCalledTimes(5);
		remove.mockRejectedValueOnce({ details: 'Access revoked' });
		alert.mockResolvedValueOnce(reply('destructive'));
		await page.deleteUser(staff);
		expect(alert).toHaveBeenLastCalledWith(
			expect.objectContaining({ message: 'Access revoked' }),
		);
		expect(readMany).toHaveBeenCalledTimes(5);
	});

	it('updates only the selected password after confirmation and the minimum length check', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.string({ maxLength: 16 }),
				fc.boolean(),
				async (password, confirmed) => {
					update.mockClear();
					alert.mockImplementationOnce(({ buttons }) => ({
						present: vi.fn(),
						onDidDismiss: vi.fn(() => {
							const valid = buttons
								.find(
									(b: { role: string }) =>
										b.role === 'confirm',
								)
								.handler({ password });
							expect(valid).toBe(password.length >= 8);
							return { role: confirmed ? 'confirm' : 'cancel' };
						}),
					}));
					await page.resetPassword(staff);
					if (confirmed && password.length >= 8)
						expect(update).toHaveBeenCalledExactlyOnceWith({
							uid: staff.uid,
							newPassword: password,
						});
					else expect(update).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261213,
				numRuns: 16,
				examples: [
					['1234567', true],
					['12345678', true],
					['12345678', false],
				],
			},
		);
	});
});
