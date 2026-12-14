import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { provideModalControllerMock } from '../../../../test-helpers';
import type { StaffAccount } from '@santashop/models';
import { UserEditorComponent } from './user-editor.component';

describe('UserEditorComponent', () => {
	let component: UserEditorComponent;
	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [UserEditorComponent, provideModalControllerMock()],
		});
		component = TestBed.inject(UserEditorComponent);
		component.ngOnInit();
	});

	const staff: StaffAccount = {
		uid: 'staff-2',
		displayName: 'Check-In Staff',
		emailAddress: 'staff@example.com',
		roles: ['checkin'],
		disabled: false,
		createdOn: new Date(),
		updatedOn: new Date(),
	};
	it('includes check-in access when creating and reopening administrator accounts', async () => {
		const modal = TestBed.inject(ModalController);
		const roles = fc.array(
			fc.constantFrom('admin' as const, 'checkin' as const),
			{ maxLength: 6 },
		);
		await fc.assert(
			fc.asyncProperty(roles, async (extra) => {
				const selected = ['admin' as const, ...extra];
				vi.mocked(modal.dismiss).mockClear();
				component.form.patchValue({
					...staff,
					roles: selected,
					password: 'Password123!',
				});
				await component.save();
				expect(modal.dismiss).toHaveBeenCalledExactlyOnceWith(
					expect.objectContaining({ roles: ['admin', 'checkin'] }),
					'create',
				);
				const edit = TestBed.runInInjectionContext(
					() => new UserEditorComponent(),
				);
				edit.account = { ...staff, roles: selected };
				edit.ngOnInit();
				expect(edit.form.controls['roles'].value).toEqual([
					'admin',
					'checkin',
				]);
			}),
			{ seed: 20261213, numRuns: 10, examples: [[[]]] },
		);
	});

	it('rejects a short optional password or a blank trimmed name before closing the editor', async () => {
		const modal = TestBed.inject(ModalController);
		component.account = staff;
		component.ngOnInit();
		for (const change of [
			{ displayName: staff.displayName, password: 'short' },
			{ displayName: '   ', password: '' },
			{ displayName: ' s ', password: 'long enough' },
		]) {
			component.form.patchValue(change);
			await component.save();
			expect(modal.dismiss).not.toHaveBeenCalled();
		}
		component.form.patchValue({ displayName: '  Valid Name  ', password: '' });
		await component.save();
		expect(modal.dismiss).toHaveBeenCalledExactlyOnceWith(
			{ uid: staff.uid, displayName: 'Valid Name', roles: staff.roles, disabled: false }, 'update',
		);
	});

	it('only includes a replacement password when supplied and can cancel an edit', async () => {
		const modal = TestBed.inject(ModalController);
		component.account = staff;
		component.isOwner = true;
		component.ngOnInit();
		expect(component.roleOptions.map((option) => option.value)).toEqual([
			'admin',
			'checkin',
		]);
		const displayName = 'Updated Staff';
		for (const password of ['', 'NewPassword!']) {
			component.form.patchValue({
				displayName,
				roles: ['admin'],
				password,
			});
			await component.save();
			expect(modal.dismiss).toHaveBeenLastCalledWith(
				{
					uid: staff.uid,
					displayName,
					roles: ['admin', 'checkin'],
					disabled: false,
					...(password ? { newPassword: password } : {}),
				},
				'update',
			);
		}
		await component.dismiss();
		expect(modal.dismiss).toHaveBeenCalledTimes(3);
		expect(modal.dismiss).toHaveBeenLastCalledWith(undefined, 'cancelled');
	});
	it('preserves a delegated review permission on an existing account and requires Admin', async () => {
		const modalController = TestBed.inject(ModalController);
		component.isOwner = true;
		component.account = {
			...staff,
			roles: ['admin', 'registration-review'],
		};
		component.ngOnInit();
		expect(component.roleOptions.map((option) => option.value)).toContain(
			'registration-review',
		);
		component.form.controls['roles'].setValue([
			'checkin',
			'registration-review',
		]);
		expect(
			component.form.controls['roles'].hasError('reviewRequiresAdmin'),
		).toBe(true);
		await component.save();
		expect(modalController.dismiss).not.toHaveBeenCalled();
		component.form.controls['roles'].setValue([
			'admin',
			'registration-review',
		]);
		await component.save();
		expect(modalController.dismiss).toHaveBeenCalledWith(
			expect.objectContaining({
				roles: ['admin', 'registration-review', 'checkin'],
			}),
			'update',
		);
		component.isOwner = false;
		expect(
			component.roleOptions.map((option) => option.value),
		).not.toContain('registration-review');
	});

	it('marks invalid create forms as touched without dismissing', async () => {
		const modalController = TestBed.inject(ModalController);
		await component.save();
		expect(component.form.touched).toBe(true);
		expect(modalController.dismiss).not.toHaveBeenCalled();
	});
});
