import { computed } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { AgeGroup, ToyType, childAgeGroup, parseCalendarDate, type Child } from '@santashop/models';
import { dateToCalendarString, MAX_BIRTHDATE, MIN_BIRTHDATE, yyyymmddToLocalDate } from '../helpers/date-time';
import { requiredText } from './account-controls';

export function newChildId(siblings: readonly Child[]): number {
	let id = Math.floor(Math.random() * 100000);
	while (siblings.some((sibling) => sibling.id === id)) id++;
	return id;
}

export abstract class ChildEditor {
	protected abstract readonly editorYear: number;
	public readonly form = new FormGroup({
		id: new FormControl<number | null>(null),
		firstName: requiredText(Validators.minLength(2), Validators.maxLength(20)),
		lastName: requiredText(Validators.minLength(2), Validators.maxLength(25)),
		dateOfBirth: requiredText(),
		ageGroup: new FormControl<AgeGroup | null | undefined>(null, Validators.required),
		toyType: new FormControl<ToyType | null | undefined>(null, Validators.required),
	});
	private readonly age = toSignal(this.form.controls.ageGroup.valueChanges);
	public readonly isInfant = computed(() => this.age() === AgeGroup.age02);
	public readonly hasSelectedAge = computed(() => !!this.age());

	public get minBirthDate(): string {
		return dateToCalendarString(MIN_BIRTHDATE(this.editorYear));
	}

	public get maxBirthDate(): string {
		return dateToCalendarString(MAX_BIRTHDATE(this.editorYear));
	}

	protected loadChild(child?: Child, id = child?.id): string {
		const dateOfBirth = child?.dateOfBirth ? dateToCalendarString(new Date(child.dateOfBirth)) : '';
		this.form.reset({
			id: id ?? null, firstName: child?.firstName ?? '', lastName: child?.lastName ?? '',
			dateOfBirth, toyType: child?.toyType ?? null,
		});
		return dateOfBirth;
	}

	protected birthdayChoices(value: string | null | undefined): Pick<Child, 'ageGroup' | 'toyType'> {
		const date = parseCalendarDate(value);
		if (!date) return {};
		const ageGroup = childAgeGroup(this.editorYear - date.getUTCFullYear());
		if (!ageGroup) return {};
		if (ageGroup === AgeGroup.age02) return { ageGroup, toyType: ToyType.infant };
		const toy = this.form.controls.toyType.value;
		return { ageGroup, toyType: toy === ToyType.infant ? undefined : toy ?? undefined };
	}

	protected editedChild(): Child | undefined {
		const { id, firstName, lastName, dateOfBirth, ageGroup, toyType } = this.form.getRawValue();
		if (this.form.invalid || !firstName || !lastName || !dateOfBirth || !ageGroup || !toyType) return;
		// A submit can precede the date change event. Never save the previous choices against a different date.
		const current = this.birthdayChoices(dateOfBirth);
		if (ageGroup !== current.ageGroup || toyType !== current.toyType) return;
		return {
			id: id ?? undefined, firstName: firstName.trim(), lastName: lastName.trim(),
			dateOfBirth: yyyymmddToLocalDate(dateOfBirth), ageGroup, toyType, enabled: true,
		};
	}
}
