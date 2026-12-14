import { ChangeDetectionStrategy, Component, computed, input, output, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import {
	IonBadge, IonButton, IonButtons, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonContent,
	IonHeader, IonIcon, IonInput, IonItem, IonListHeader, IonModal, IonNote, IonRadio, IonRadioGroup,
	IonTitle, IonToolbar,
} from '@ionic/angular/standalone';
import { AgeGroup, type Child, ToyType, childAgeGroup } from '@santashop/models';
import {
	MAX_BIRTHDATE, MIN_BIRTHDATE, dateToCalendarString, getAgeFromDate, yyyymmddToLocalDate,
} from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { addCircle, trashOutline } from 'ionicons/icons';
import { RegistrationChildrenComponent } from '../../registration-children.component';

function nameControl(): FormControl<string> {
	return new FormControl('', {
		nonNullable: true,
		validators: [Validators.required, Validators.minLength(2), Validators.maxLength(25)],
	});
}

function newChildId(): number {
	return Math.floor(Math.random() * 100000);
}

@Component({
	selector: 'app-children-card',
	templateUrl: './children-card.component.html',
	styleUrls: ['./children-card.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, TranslateModule, RegistrationChildrenComponent, IonBadge, IonButton,
		IonButtons, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonContent, IonHeader,
		IonIcon, IonInput, IonItem, IonListHeader, IonModal, IonNote, IonRadio, IonRadioGroup,
		IonTitle, IonToolbar,
	],
})
export class ChildrenCardComponent {
	public readonly children = input<Child[]>([]);
	public readonly childCount = input(0);
	public readonly programYear = input(0);
	public readonly busy = input(false);
	public readonly collapsed = input(false);
	public readonly saveRequested = output<ChildSaveRequest>();
	public readonly deleteRequested = output<Child>();
	public readonly editorOpen = signal(false);
	public readonly editingChild = signal<Child | undefined>(undefined);
	private readonly group = signal<AgeGroup | undefined>(undefined);
	public readonly isInfant = computed(() => this.group() === AgeGroup.age02);
	public readonly hasSelectedAge = computed(() => !!this.group());
	public readonly showToyTypeControls = computed(() => this.hasSelectedAge() && !this.isInfant());
	private readonly firstNameInput = viewChild<IonInput>('firstNameInput');
	public readonly form = new FormGroup({
		id: new FormControl(newChildId(), { nonNullable: true }),
		firstName: nameControl(),
		lastName: nameControl(),
		dateOfBirth: new FormControl('', { nonNullable: true, validators: Validators.required }),
		ageGroup: new FormControl<AgeGroup | null>(null, Validators.required),
		toyType: new FormControl<ToyType | null>(null, Validators.required),
		programYearAdded: new FormControl(0, { nonNullable: true }),
		enabled: new FormControl(true, { nonNullable: true }),
	});

	constructor() {
		addIcons({ trashOutline, addCircle });
	}

	public get minBirthDate(): string {
		return dateToCalendarString(MIN_BIRTHDATE(this.effectiveProgramYear()));
	}

	public get maxBirthDate(): string {
		return dateToCalendarString(MAX_BIRTHDATE(this.effectiveProgramYear()));
	}

	public openNewChild(): void {
		this.editChild();
	}

	public editChild(child?: Child): void {
		this.editingChild.set(child);
		const dateOfBirth = child ? dateToCalendarString(new Date(child.dateOfBirth)) : '';
		this.form.reset({
			id: child?.id ?? newChildId(),
			firstName: child?.firstName ?? '',
			lastName: child?.lastName ?? '',
			dateOfBirth,
			ageGroup: child?.ageGroup ?? null,
			toyType: child?.toyType ?? null,
			programYearAdded: child?.programYearAdded ?? this.programYear(),
			enabled: child?.enabled ?? true,
		});
		this.birthdaySelected(dateOfBirth);
		this.editorOpen.set(true);
		this.focusFirstName();
	}

	public birthdaySelected(value: string | null | undefined): void {
		const group = value?.startsWith('2')
			? childAgeGroup(getAgeFromDate(yyyymmddToLocalDate(value), MAX_BIRTHDATE(this.effectiveProgramYear())))
			: undefined;
		const { ageGroup, toyType } = this.form.controls;
		this.group.set(group);
		ageGroup.setValue(group ?? null);
		if (this.isInfant()) toyType.setValue(ToyType.infant);
		else if (!group || toyType.value === ToyType.infant) toyType.setValue(null);
	}

	public saveChild(): void {
		if (this.form.invalid || this.busy()) {
			this.form.markAllAsTouched();
			return;
		}
		const value = this.form.getRawValue();
		this.saveRequested.emit({
			isNew: this.editingChild()?.id === undefined,
			child: {
				...value,
				firstName: value.firstName.trim(),
				lastName: value.lastName.trim(),
				dateOfBirth: yyyymmddToLocalDate(value.dateOfBirth),
				ageGroup: value.ageGroup ?? undefined,
				toyType: value.toyType ?? undefined,
			},
		});
	}

	public deleteCurrentChild(): void {
		const child = this.editingChild();
		if (child && !this.busy()) this.deleteRequested.emit(child);
	}

	public collapseEditor(): void {
		this.editorOpen.set(false);
	}

	public modalPresented(): void {
		this.focusFirstName();
	}

	private effectiveProgramYear(): number {
		return this.programYear() || new Date().getFullYear();
	}

	private focusFirstName(): void {
		window.setTimeout(() => void this.firstNameInput()?.setFocus());
	}
}

export interface ChildSaveRequest {
	child: Child;
	isNew: boolean;
}
