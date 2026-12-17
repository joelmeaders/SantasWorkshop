import { FieldDirective, DialogDirective } from '@santashop/core/ui';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	ElementRef,
	inject,
	Injector,
	input,
	output,
	signal,
	viewChild,
} from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { Child } from '@santashop/models';
import { ChildEditor, NiceFormErrorPipe, newChildId } from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';
import { RegistrationChildrenComponent } from '../../registration-children.component';

@Component({
	selector: 'app-children-card',
	templateUrl: './children-card.component.html',
	styleUrls: ['./children-card.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, TranslateModule, NiceFormErrorPipe, RegistrationChildrenComponent,
		FieldDirective, DialogDirective,
	],
})
export class ChildrenCardComponent extends ChildEditor {
	public readonly children = input<Child[]>([]);
	public readonly childCount = input(0);
	public readonly programYear = input(0);
	public readonly busy = input(false);
	public readonly collapsed = input(false);
	public readonly saveRequested = output<ChildSaveRequest>();
	public readonly deleteRequested = output<Child>();
	public readonly editorOpen = signal(false);
	public readonly editingChild = signal<Child | undefined>(undefined);
	public readonly showToyTypeControls = computed(() => this.hasSelectedAge() && !this.isInfant());
	protected readonly nameFields = [
		{ key: 'firstName', label: 'ADDCHILD.FIRST_NAME', autocomplete: 'given-name' },
		{ key: 'lastName', label: 'ADDCHILD.LAST_NAME', autocomplete: 'family-name' },
	] as const;
	private readonly injector = inject(Injector);
	private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
	private readonly firstNameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

	protected get editorYear(): number {
		return this.programYear() || new Date().getFullYear();
	}

	public openNewChild(): void {
		this.editChild();
	}

	public editChild(child?: Child): void {
		this.editingChild.set(child);
		const birthday = this.loadChild(child, child?.id ?? newChildId(this.children()));
		this.birthdaySelected(birthday);
		this.editorOpen.set(true);
		afterNextRender(() => this.firstNameInput()?.nativeElement.focus(), { injector: this.injector });
	}

	public birthdaySelected(value: string | null | undefined): void {
		const { ageGroup, toyType } = this.birthdayChoices(value);
		this.form.patchValue({ ageGroup: ageGroup ?? null, toyType: toyType ?? null });
	}

	public saveChild(): void {
		const child = this.editedChild();
		if (!child || this.busy()) {
			this.form.markAllAsTouched();
			return;
		}
		const previous = this.editingChild();
		this.saveRequested.emit({
			isNew: previous?.id === undefined,
			child: {
				...child,
				programYearAdded: previous?.programYearAdded ?? this.programYear(),
				enabled: previous?.enabled ?? true,
			},
		});
	}

	public deleteCurrentChild(): void {
		const child = this.editingChild();
		if (child && !this.busy()) this.deleteRequested.emit(child);
	}

	public collapseEditor(): void {
		if (!this.editorOpen()) return;
		this.editorOpen.set(false);
		afterNextRender(() => {
			if (document.activeElement === document.body) this.addButton()?.nativeElement.focus();
		}, { injector: this.injector });
	}
}

export interface ChildSaveRequest {
	child: Child;
	isNew: boolean;
}
