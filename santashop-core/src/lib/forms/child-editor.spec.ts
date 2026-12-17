import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type Child, AgeGroup, ToyType } from '@santashop/models';
import * as fc from 'fast-check';
import { vi, describe, expect, it } from 'vitest';
import { ChildEditor } from './child-editor';

describe('Child editor shared by staff and shoppers', () => {
	function createEditor(year = 2030, busy = signal(false)): ChildEditor {
		return TestBed.runInInjectionContext(() => new ChildEditor(signal(year), busy));
	}

	it('derives the age band, toy choices and date limits from the selected program year', () => {
		const year = signal(2026);
		const editor = TestBed.runInInjectionContext(() => new ChildEditor(year));
		const groups = [AgeGroup.age02, AgeGroup.age35, AgeGroup.age68, AgeGroup.age911];
		fc.assert(fc.property(
			fc.integer({ min: 2025, max: 2040 }), fc.integer({ min: 0, max: 13 }),
			fc.constantFrom('01-01', '02-28', '06-01', '12-31'),
			(program, age, day) => {
				year.set(program);
				editor.birthdaySelected(String(program - age) + '-' + day);
				expect(editor.minBirthDate()).toBe(program - 11 + '-01-01');
				expect(editor.maxBirthDate()).toBe(program + '-12-31');
				expect(editor.hasSelectedAge()).toBe(age < 12);
				expect(editor.isInfant()).toBe(age < 3);
				expect(editor.showToyTypeControls()).toBe(age >= 3 && age < 12);
				expect(editor.form.controls.ageGroup.value).toBe(groups[Math.floor(age / 3)] ?? null);
				expect(editor.form.controls.toyType.value).toBe(age < 3 ? ToyType.infant : null);
			},
		), {
			seed: 20261210, numRuns: 60,
			examples: Array.from({ length: 14 }, (_, age): [number, number, '01-01' | '12-31'] =>
				[2025, age, age % 2 ? '01-01' : '12-31']),
		});
	});

	it.each(['2029-02-29', '2023-04-31', '2031-01-01'])('rejects the invalid birthday %s after a valid one', dateOfBirth => {
		const editor = createEditor();
		editor.birthdaySelected('2029-02-28');
		editor.form.patchValue({ firstName: 'Taylor', lastName: 'Tester', dateOfBirth });
		editor.birthdaySelected(dateOfBirth);
		expect(editor.hasSelectedAge()).toBe(false);
		expect(editor.save([])).toBeUndefined();
	});

	it('revalidates an existing child who turned twelve before allowing a name edit', () => {
		const editor = createEditor();
		editor.open({
			id: 12, firstName: 'Before', lastName: 'Tester', dateOfBirth: new Date(2018, 11, 31),
			ageGroup: AgeGroup.age911, toyType: ToyType.girl, enabled: true,
		});
		editor.form.controls.firstName.setValue('After');
		expect(editor.save([])).toBeUndefined();
		expect(editor.form.invalid).toBe(true);
	});

	it('keeps the original child identity and year through a busy edit and clears for the next child', () => {
		const busy = signal(true);
		const editor = createEditor(2026, busy);
		const original: Child = {
			id: 0, firstName: 'Sky', lastName: 'Garcia', dateOfBirth: new Date(2020, 10, 2),
			toyType: ToyType.girl, enabled: false, programYearAdded: 2025,
		};
		editor.open(original);
		editor.form.controls.firstName.setValue('Skye');
		expect(editor.save([])).toBeUndefined();
		expect(editor.removable()).toBeUndefined();
		busy.set(false);
		expect(editor.save([])).toEqual({
			isNew: false, child: expect.objectContaining({ ...original, firstName: 'Skye' }),
		});
		expect(editor.removable()).toBe(original);
		editor.open();
		expect(editor.original()).toBeUndefined();
		expect(editor.form.controls.firstName.value).toBe('');
	});

	it('keeps a new sibling id distinct and stable across retries', () => {
		const random = vi.spyOn(Math, 'random').mockReturnValue(0.125);
		try {
			const editor = createEditor();
			const siblings = [{ id: 12500, firstName: 'Ari', lastName: 'Tester', dateOfBirth: new Date(2028, 0, 1), enabled: true }];
			editor.form.patchValue({ firstName: 'Sam', lastName: 'Tester', dateOfBirth: '2029-01-01' });
			editor.birthdaySelected('2029-01-01');
			const saved = editor.save(siblings);
			expect(saved?.isNew).toBe(true);
			expect(Number.isSafeInteger(saved?.child.id)).toBe(true);
			expect(saved?.child.id).not.toBe(12500);
			random.mockReturnValue(0.5);
			expect(editor.save(siblings)).toEqual(saved);
		} finally {
			random.mockRestore();
		}
	});

	it('never saves a changed date with the previous age group before the date change event arrives', () => {
		const editor = createEditor(2026);
		fc.assert(fc.property(fc.integer({ min: 3, max: 11 }), (age) => {
			const birthday = String(2026 - age) + '-12-31';
			editor.form.reset({ id: 0, firstName: ' Sky ', lastName: ' Garcia ', toyType: ToyType.girl });
			editor.form.controls.dateOfBirth.setValue(birthday);
			editor.birthdaySelected(birthday);
			expect(editor.save([])?.child).toMatchObject({
				id: 0, firstName: 'Sky', lastName: 'Garcia', toyType: ToyType.girl,
				dateOfBirth: new Date(2026 - age, 11, 31),
			});

			editor.form.controls.dateOfBirth.setValue('2024-01-01');
			expect(editor.save([])?.child).toBeUndefined();
			editor.birthdaySelected('2024-01-01');
			expect(editor.save([])?.child).toMatchObject({ ageGroup: AgeGroup.age02, toyType: ToyType.infant });

			editor.form.controls.dateOfBirth.setValue(birthday);
			editor.birthdaySelected(birthday);
			expect(editor.save([])?.child).toBeUndefined();
			editor.form.controls.toyType.setValue(ToyType.boy);
			expect(editor.save([])?.child.toyType).toBe(ToyType.boy);
		}));
	});
});
