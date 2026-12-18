import { signal, type Signal, computed } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { AgeGroup, ToyType, childAgeGroup, parseCalendarDate, type Child } from '@santashop/models';
import { dateToCalendarString, MAX_BIRTHDATE, MIN_BIRTHDATE, yyyymmddToLocalDate } from '../helpers/date-time';
import { requiredText } from './account-controls';

export interface ChildSaveRequest {
	child: Child;
	isNew: boolean;
}

export function newChildId(siblings: readonly Child[]): number {
	let id = Math.floor(Math.random() * 100000);
	while (siblings.some((sibling) => sibling.id === id)) id++;
	return id;
}

export class ChildEditor {
	public readonly original = signal<Child | undefined>(undefined);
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

	public readonly showToyTypeControls = computed(() => this.hasSelectedAge() && !this.isInfant());
	public readonly minBirthDate = computed(() => dateToCalendarString(MIN_BIRTHDATE(this.year())));
	public readonly maxBirthDate = computed(() => dateToCalendarString(MAX_BIRTHDATE(this.year())));

	public readonly removable = computed(() => this.busy() ? undefined : this.original());

	constructor(private readonly year: Signal<number>, private readonly busy: Signal<boolean> = signal(false)) {}

	public open(child?: Child): void {
		this.original.set(child);
		const dateOfBirth = child?.dateOfBirth ? dateToCalendarString(new Date(child.dateOfBirth)) : '';
		this.form.reset({
			id: child?.id ?? null, firstName: child?.firstName ?? '', lastName: child?.lastName ?? '',
			dateOfBirth, toyType: child?.toyType ?? null,
		});
		this.birthdaySelected(dateOfBirth);
	}

	public birthdaySelected(value: string | null | undefined): void {
		const { ageGroup, toyType } = this.birthdayChoices(value);
		this.form.patchValue({ ageGroup: ageGroup ?? null, toyType: toyType ?? null });
	}

	private birthdayChoices(value: string | null | undefined): Pick<Child, 'ageGroup' | 'toyType'> {
		const date = parseCalendarDate(value);
		if (!date) return {};
		const ageGroup = childAgeGroup(this.year() - date.getUTCFullYear());
		if (!ageGroup) return {};
		if (ageGroup === AgeGroup.age02) return { ageGroup, toyType: ToyType.infant };
		const toy = this.form.controls.toyType.value;
		return { ageGroup, toyType: toy === ToyType.infant ? undefined : toy ?? undefined };
	}

	public save(siblings: readonly Child[]): ChildSaveRequest | undefined {
		if (this.busy()) return;
		const { id, firstName, lastName, dateOfBirth, ageGroup, toyType } = this.form.getRawValue();
		if (this.form.invalid || !firstName || !lastName || !dateOfBirth || !ageGroup || !toyType) {
			this.form.markAllAsTouched();
			return;
		}
		// A submit can precede the date change event. Never save the previous choices against a different date.
		const current = this.birthdayChoices(dateOfBirth);
		if (ageGroup !== current.ageGroup || toyType !== current.toyType) return;
		const original = this.original();
		const childId = id ?? newChildId(siblings);
		// A retried save must keep the same id until another child is opened.
		if (id === null) this.form.controls.id.setValue(childId);
		return {
			isNew: original?.id === undefined,
			child: {
				id: childId, firstName: firstName.trim(), lastName: lastName.trim(),
				dateOfBirth: yyyymmddToLocalDate(dateOfBirth), ageGroup, toyType, enabled: original?.enabled ?? true,
				...(original?.programYearAdded !== undefined && { programYearAdded: original.programYearAdded }),
			},
		};
	}
}
