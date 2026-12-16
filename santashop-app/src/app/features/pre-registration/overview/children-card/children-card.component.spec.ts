import {
	createComponentWithoutTemplate,
	type ComponentInputs,
} from '../../../../../../../test-helpers/vitest';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ToyType } from '@santashop/models';
import { ChildrenCardComponent } from './children-card.component';

describe('ChildrenCardComponent', () => {
	let component: ChildrenCardComponent;
	let fixture: ComponentInputs<ChildrenCardComponent>;

	beforeEach(() => {
		fixture = createComponentWithoutTemplate(ChildrenCardComponent);
		component = fixture.instance;
	});

	it('derives eligibility and toy choices for any age at year end', () => {
		const groups = ['0-2', '3-5', '6-8', '9-11'];
		fc.assert(
			fc.property(
				fc.integer({ min: 2025, max: 2040 }),
				fc.integer({ min: 0, max: 13 }),
				(year, age) => {
					fixture.setInput('programYear', year);
					component.birthdaySelected(String(year - age) + '-12-31');
					expect(component.hasSelectedAge()).toBe(age < 12);
					expect(component.isInfant()).toBe(age < 3);
					expect(component.showToyTypeControls()).toBe(
						age >= 3 && age < 12,
					);
					expect(component.form.controls.ageGroup.value).toBe(
						age < 12 ? groups[Math.floor(age / 3)] : null,
					);
					if (age < 3)
						expect(component.form.controls.toyType.value).toBe(
							'infants',
						);
					else
						expect(
							component.form.controls.toyType.value,
						).toBeNull();
					expect(component.minBirthDate).toBe(
						String(year - 11) + '-01-01',
					);
					expect(component.maxBirthDate).toBe(
						String(year) + '-12-31',
					);
				},
			),
			{
				seed: 20261210,
				numRuns: 60,
				examples: [
					[2025, 0],
					[2025, 2],
					[2025, 3],
					[2025, 11],
					[2025, 12],
				],
			},
		);
	});

	it('revalidates a saved twelve-year-old before allowing a name edit', () => {
		const programYear = new Date().getFullYear() + 3;
		fixture.setInput('programYear', programYear);
		const savedChild = vi.fn();
		component.saveRequested.subscribe(savedChild);
		component.editChild({
			id: 12,
			firstName: 'Before',
			lastName: 'Tester',
			dateOfBirth: new Date(programYear - 12, 11, 31),
			ageGroup: '9-11' as never,
			toyType: 'girls' as never,
			enabled: true,
		});
		component.form.controls.firstName.setValue('After');
		component.saveChild();

		expect(component.form.invalid).toBe(true);
		expect(savedChild).not.toHaveBeenCalled();
	});

	it.each(['2029-02-29', '2023-04-31', '2031-01-01'])('prevents saving an invalid birthday %s', (value) => {
		fixture.setInput('programYear', 2030);
		const save = vi.fn();
		component.saveRequested.subscribe(save);
		component.openNewChild();
		component.form.patchValue({ firstName: 'Taylor', lastName: 'Tester', dateOfBirth: value });
		component.birthdaySelected(value);
		component.saveChild();
		expect(component.hasSelectedAge()).toBe(false);
		expect(save).not.toHaveBeenCalled();
	});

	it('keeps new siblings distinct even when the first generated ID is already in use', () => {
		const random = vi.spyOn(Math, 'random').mockReturnValue(0.125);
		try {
			fixture.setInput('programYear', 2030);
			fixture.setInput('children', [{
				id: 12500, firstName: 'Ari', lastName: 'Tester', dateOfBirth: new Date(2028, 0, 1), enabled: true,
			}]);
			const save = vi.fn();
			component.saveRequested.subscribe(save);
			component.openNewChild();
			component.form.patchValue({ firstName: 'Sam', lastName: 'Tester', dateOfBirth: '2029-01-01' });
			component.birthdaySelected('2029-01-01');
			component.saveChild();
			expect(save).toHaveBeenCalledOnce();
			const [{ child, isNew }] = save.mock.calls[0];
			expect(isNew).toBe(true);
			expect(Number.isSafeInteger(child.id)).toBe(true);
			expect(child.id).not.toBe(12500);
		} finally {
			random.mockRestore();
		}
	});

	it('keeps the original child identity and registration year through a busy edit', () => {
		fixture.setInput('programYear', 2026);
		const original = {
			id: 0, firstName: 'Sky', lastName: 'Garcia', dateOfBirth: new Date(2020, 10, 2),
			toyType: ToyType.girl, enabled: false, programYearAdded: 2025,
		};
		const save = vi.fn();
		const remove = vi.fn();
		component.saveRequested.subscribe(save);
		component.deleteRequested.subscribe(remove);
		component.editChild(original);
		component.form.controls.firstName.setValue('Skye');

		fixture.setInput('busy', true);
		component.saveChild();
		component.deleteCurrentChild();
		expect(save).not.toHaveBeenCalled();
		expect(remove).not.toHaveBeenCalled();

		fixture.setInput('busy', false);
		component.saveChild();
		expect(save).toHaveBeenCalledExactlyOnceWith({
			isNew: false,
			child: expect.objectContaining({ ...original, firstName: 'Skye' }),
		});
		component.deleteCurrentChild();
		expect(remove).toHaveBeenCalledExactlyOnceWith(original);
		component.collapseEditor();
		expect(component.editorOpen()).toBe(false);
	});

	it('opens a cleared add-child modal', () => {
		component.form.controls.firstName.setValue('Existing');
		component.openNewChild();

		expect(component.editorOpen()).toBe(true);
		expect(component.editingChild()).toBeUndefined();
		expect(component.form.controls.firstName.value).toBe('');
	});
});
