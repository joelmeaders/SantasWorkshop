import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular/standalone';
import { AgeGroup, ToyType, type Child } from '@santashop/models';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { AddEditChildModalComponent } from './add-edit-child-modal.component';
import {
	provideAlertControllerMock,
	provideModalControllerMock,
} from '../../../../test-helpers';

describe('AddEditChildModalComponent', () => {
	const programYear = 2030;
	let component: AddEditChildModalComponent;
	function editorFor(child?: Child): AddEditChildModalComponent {
		const editor = TestBed.runInInjectionContext(
			() => new AddEditChildModalComponent(),
		);
		editor.child = child;
		editor.ngOnInit();
		return editor;
	}
	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				{
					provide: ChangeDetectorRef,
					useValue: { markForCheck: vi.fn() },
				},
				{ provide: PROGRAM_YEAR, useValue: programYear },
				provideModalControllerMock(),
				provideAlertControllerMock(),
			],
		});
		component = editorFor();
	});

	it('derives the birth date window from the program year', () => {
		expect(component.minBirthDate).toBe('2019-01-01');
		expect(component.maxBirthDate).toBe('2030-12-31');
	});

	it('accepts 25 last-name characters and rejects 26', () => {
		const lastName = component.form.controls['lastName'];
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
		const editComponent = editorFor(child);
		expect(editComponent.form.controls['firstName'].value).toBe('Kid');
		expect(editComponent.form.controls['lastName'].value).toBe('Tester');
		expect(editComponent.form.controls['dateOfBirth'].value).toBe(
			`${programYear - 4}-01-15`,
		);
		expect(editComponent.form.controls['ageGroup'].value).toBe(
			AgeGroup.age35,
		);
	});

	it('keeps the original child when editing ID zero', async () => {
		const editor = editorFor({
			id: 0, firstName: 'Before', lastName: 'Tester', dateOfBirth: new Date(programYear - 1, 4, 1),
			toyType: ToyType.infant, enabled: true,
		});
		editor.form.controls['firstName'].setValue('After');
		await editor.saveChild();
		expect(TestBed.inject(ModalController).dismiss).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ id: 0, firstName: 'After' }), 'edit',
		);
	});

	it('does not carry an eligible age into a nonexistent date', async () => {
		await component.birthdaySelected({ detail: { value: '2029-02-28' } });
		component.form.patchValue({ firstName: 'Taylor', lastName: 'Tester', dateOfBirth: '2029-02-29' });
		await component.birthdaySelected({ detail: { value: '2029-02-29' } });
		await component.saveChild();
		expect(TestBed.inject(ModalController).dismiss).not.toHaveBeenCalled();
		expect(component.isInfant()).toBe(false);
	});

	it('dismisses an edited child with the edit role', async () => {
		const modalController = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		const child = {
			id: 17,
			firstName: 'Kid',
			lastName: 'Tester',
			dateOfBirth: new Date(),
			enabled: true,
		} satisfies Child;

		await component.dismiss(child);

		expect(modalController.dismiss).toHaveBeenCalledWith(child, 'edit');
	});

	it('assigns a stable id and add role to a new child', async () => {
		const modalController = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		vi.spyOn(Math, 'random').mockReturnValue(0.12345);
		const child: Child = {
			firstName: 'New',
			lastName: 'Child',
			dateOfBirth: new Date(),
			enabled: true,
		};

		await component.dismiss(child);

		expect(child.id).toBe(12345);
		expect(modalController.dismiss).toHaveBeenCalledWith(child, 'add');
	});

	it('derives the age band and infant defaults for eligible birthdays', async () => {
		const groups = [
			AgeGroup.age02,
			AgeGroup.age35,
			AgeGroup.age68,
			AgeGroup.age911,
		];
		const alerts = TestBed.inject(AlertController);

		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 0, max: 11 }),
				fc.constantFrom('01-01', '02-28', '06-01', '12-31'),
				async (age, monthAndDay) => {
					await component.birthdaySelected({
						detail: {
							value: `${programYear - age}-${monthAndDay}`,
						},
					});

					expect(component.form.controls['ageGroup'].value).toBe(
						groups[Math.floor(age / 3)],
					);
					expect(component.isInfant()).toBe(age < 3);
					if (age < 3)
						expect(component.form.controls['toyType'].value).toBe(
							ToyType.infant,
						);
					expect(alerts.create).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261211,
				numRuns: 40,
				examples: [
					[0, '12-31'],
					[1, '06-01'],
					[2, '12-31'],
					[3, '01-01'],
					[4, '06-01'],
					[5, '12-31'],
					[6, '01-01'],
					[7, '06-01'],
					[8, '12-31'],
					[9, '01-01'],
					[10, '06-01'],
					[11, '01-01'],
				],
			},
		);
	});

	it('clears the infant toy type when the child becomes school age', async () => {
		const year = programYear;

		await component.birthdaySelected({
			detail: { value: `${year - 1}-06-01` },
		});
		expect(component.form.controls['toyType'].value).toBe(ToyType.infant);

		await component.birthdaySelected({
			detail: { value: `${year - 4}-06-01` },
		});

		expect(component.form.controls['ageGroup'].value).toBe(AgeGroup.age35);
		expect(component.form.controls['toyType'].value).toBeUndefined();
		expect(component.form.controls['toyType'].invalid).toBe(true);
	});

	it('alerts and clears an over-age birthday', async () => {
		const alerts = TestBed.inject(
			AlertController,
		) as Mocked<AlertController>;

		await component.birthdaySelected({
			detail: { value: `${programYear - 12}-12-31` },
		});

		expect(alerts.create).toHaveBeenCalledWith(
			expect.objectContaining({ header: 'This child is too old' }),
		);
		expect(component.form.controls['dateOfBirth'].value).toBeUndefined();
	});

	it('preserves local and legacy UTC birthdays across name edits', async () => {
		const year = programYear - 8;
		const dates = fc.integer({ min: 1, max: 365 });
		const dismiss = vi.mocked(TestBed.inject(ModalController).dismiss);
		await fc.assert(
			fc.asyncProperty(dates, fc.boolean(), async (day, legacy) => {
				const local = new Date(year, 0, day);
				const utc = new Date(Date.UTC(year, 0, day));
				const modal = editorFor({
					id: 17,
					firstName: 'Before',
					lastName: 'Tester',
					dateOfBirth: legacy ? utc : local,
					ageGroup: AgeGroup.age68,
					toyType: ToyType.girl,
					enabled: true,
				});
				expect(modal.form.controls['dateOfBirth'].value).toBe(
					utc.toISOString().slice(0, 10),
				);
				expect(modal.minBirthDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
				expect(modal.maxBirthDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
				modal.form.controls['firstName'].setValue('After');
				dismiss.mockClear();
				await modal.saveChild();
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
		component.form.setValue({
			id: null,
			firstName: 'Taylor',
			lastName: 'Tester',
			dateOfBirth: `${programYear - 6}-05-01`,
			ageGroup: AgeGroup.age68,
			toyType: ToyType.boy,
		});
		vi.spyOn(Math, 'random').mockReturnValue(0.5);

		await component.saveChild();
		await component.dismiss();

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
