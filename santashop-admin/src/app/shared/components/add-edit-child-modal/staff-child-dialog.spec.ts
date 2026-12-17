import { AlertController, ModalController } from '@santashop/core/ui';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AgeGroup, ToyType, type Child } from '@santashop/models';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { StaffChildDialog } from './staff-child-dialog';
import {
	provideAlertControllerMock,
	provideModalControllerMock,
} from '../../../../test-helpers';

describe('StaffChildDialog', () => {
	const programYear = 2030;
	let dialog: StaffChildDialog;
	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				StaffChildDialog,
				{ provide: PROGRAM_YEAR, useValue: programYear },
				provideModalControllerMock(),
				provideAlertControllerMock(),
			],
		});
		dialog = TestBed.inject(StaffChildDialog);
	});

	it('accepts 25 last-name characters and rejects 26', () => {
		const lastName = dialog.editor.form.controls.lastName;
		lastName.setValue('A'.repeat(25));
		expect(lastName.valid).toBe(true);
		lastName.setValue('A'.repeat(26));
		expect(lastName.hasError('maxlength')).toBe(true);
	});

	it('restores the saved child for editing', () => {
		const child = {
			id: 17,
			firstName: 'Kid',
			lastName: 'Tester',
			dateOfBirth: new Date(`${programYear - 4}-01-15T00:00:00`),
			ageGroup: AgeGroup.age35,
			toyType: ToyType.girl,
			enabled: true,
		} satisfies Child;
		dialog.open(child);
		expect(dialog.editor.form.controls.firstName.value).toBe('Kid');
		expect(dialog.editor.form.controls.lastName.value).toBe('Tester');
		expect(dialog.editor.form.controls.dateOfBirth.value).toBe(
			`${programYear - 4}-01-15`,
		);
		expect(dialog.editor.form.controls.ageGroup.value).toBe(
			AgeGroup.age35,
		);
	});

	it('keeps the original child when editing ID zero', async () => {
		dialog.open({
			id: 0, firstName: 'Before', lastName: 'Tester', dateOfBirth: new Date(programYear - 1, 4, 1),
			toyType: ToyType.infant, enabled: true,
		});
		dialog.editor.form.controls.firstName.setValue('After');
		await dialog.save([]);
		expect(TestBed.inject(ModalController).dismiss).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ id: 0, firstName: 'After' }), 'edit',
		);
	});

	it('does not carry an eligible age into a nonexistent date', async () => {
		await dialog.birthdaySelected('2029-02-28');
		dialog.editor.form.patchValue({ firstName: 'Taylor', lastName: 'Tester', dateOfBirth: '2029-02-29' });
		await dialog.birthdaySelected('2029-02-29');
		await dialog.save([]);
		expect(TestBed.inject(ModalController).dismiss).not.toHaveBeenCalled();
		expect(dialog.editor.isInfant()).toBe(false);
	});

	it('accepts valid birthdays without an alert and clears infant toys on an age change', async () => {
		await dialog.birthdaySelected('2029-06-01');
		expect(dialog.editor.form.controls.toyType.value).toBe(ToyType.infant);
		await dialog.birthdaySelected('2026-06-01');
		expect(dialog.editor.form.controls.ageGroup.value).toBe(AgeGroup.age35);
		expect(dialog.editor.form.controls.toyType.invalid).toBe(true);
		expect(TestBed.inject(AlertController).create).not.toHaveBeenCalled();
	});

	it('alerts and clears an over-age birthday', async () => {
		const alerts = TestBed.inject(
			AlertController,
		) as Mocked<AlertController>;

		await dialog.birthdaySelected(`${programYear - 12}-12-31`);

		expect(alerts.create).toHaveBeenCalledWith(
			expect.objectContaining({ header: 'This child is too old' }),
		);
		expect(dialog.editor.form.controls.dateOfBirth.value).toBeUndefined();
	});

	it('preserves local and legacy UTC birthdays across name edits', async () => {
		const year = programYear - 8;
		const dates = fc.integer({ min: 1, max: 365 });
		const dismiss = vi.mocked(TestBed.inject(ModalController).dismiss);
		await fc.assert(
			fc.asyncProperty(dates, fc.boolean(), async (day, legacy) => {
				const local = new Date(year, 0, day);
				const utc = new Date(Date.UTC(year, 0, day));
				dialog.open({
					id: 17,
					firstName: 'Before',
					lastName: 'Tester',
					dateOfBirth: legacy ? utc : local,
					ageGroup: AgeGroup.age68,
					toyType: ToyType.girl,
					enabled: true,
				});
				expect(dialog.editor.form.controls.dateOfBirth.value).toBe(
					utc.toISOString().slice(0, 10),
				);

				dialog.editor.form.controls.firstName.setValue('After');
				dismiss.mockClear();
				await dialog.save([]);
				expect(dismiss).toHaveBeenCalledWith(
					expect.objectContaining({
						firstName: 'After',
						dateOfBirth: local,
					}),
					'edit',
				);
			}),
			{
				seed: 20261213,
				numRuns: 12,
				examples: [
					[166, true],
					[166, false],
				],
			},
		);
	});
	it('saves a form child as an add result and cancels without a child', async () => {
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		dialog.editor.form.setValue({
			id: null,
			firstName: 'Taylor',
			lastName: 'Tester',
			dateOfBirth: `${programYear - 6}-05-01`,
			ageGroup: AgeGroup.age68,
			toyType: ToyType.boy,
		});
		vi.spyOn(Math, 'random').mockReturnValue(0.5);

		await dialog.save([]);
		await dialog.cancel();

		expect(modal.dismiss).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({
				id: 50000,
				firstName: 'Taylor',
				dateOfBirth: expect.any(Date),
			}),
			'add',
		);
		expect(modal.dismiss).toHaveBeenLastCalledWith(undefined, 'cancelled');
	});
});
