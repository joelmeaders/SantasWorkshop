import { TestBed } from '@angular/core/testing';
import { AgeGroup, ToyType } from '@santashop/models';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ChildEditor } from './child-editor';

class FamilyForm extends ChildEditor {
	protected override readonly editorYear = 2026;

	public chooseBirthday(date: string): void {
		const { ageGroup, toyType } = this.birthdayChoices(date);
		this.form.patchValue({ dateOfBirth: date, ageGroup, toyType });
	}

	public readonly save = this.editedChild;
}

describe('Child editor shared by staff and shoppers', () => {
	it('never saves a changed date with the previous age group before the date change event arrives', () => {
		const editor = TestBed.runInInjectionContext(() => new FamilyForm());
		fc.assert(fc.property(fc.integer({ min: 3, max: 11 }), (age) => {
			const birthday = String(2026 - age) + '-12-31';
			editor.form.reset({ id: 0, firstName: ' Sky ', lastName: ' Garcia ', toyType: ToyType.girl });
			editor.chooseBirthday(birthday);
			expect(editor.save()).toMatchObject({
				id: 0, firstName: 'Sky', lastName: 'Garcia', toyType: ToyType.girl,
				dateOfBirth: new Date(2026 - age, 11, 31),
			});

			editor.form.controls.dateOfBirth.setValue('2024-01-01');
			expect(editor.save()).toBeUndefined();
			editor.chooseBirthday('2024-01-01');
			expect(editor.save()).toMatchObject({ ageGroup: AgeGroup.age02, toyType: ToyType.infant });

			editor.chooseBirthday(birthday);
			expect(editor.save()).toBeUndefined();
			editor.form.controls.toyType.setValue(ToyType.boy);
			expect(editor.save()?.toyType).toBe(ToyType.boy);
		}));
	});
});
