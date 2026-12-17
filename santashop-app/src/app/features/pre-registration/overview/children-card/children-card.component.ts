import { FieldDirective, DialogDirective } from '@santashop/core/ui';
import {
	afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, Injector, input, output, signal, viewChild,
} from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { Child } from '@santashop/models';
import { ChildEditor, NiceFormErrorPipe, type ChildSaveRequest } from '@santashop/core';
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
export class ChildrenCardComponent {
	public readonly children = input<Child[]>([]);
	public readonly programYear = input.required<number>();
	public readonly busy = input(false);
	public readonly collapsed = input(false);
	public readonly saveRequested = output<ChildSaveRequest>();
	public readonly deleteRequested = output<Child>();
	public readonly editorOpen = signal(false);
	protected readonly editor = new ChildEditor(this.programYear, this.busy);
	protected readonly nameFields = [
		{ key: 'firstName', label: 'ADDCHILD.FIRST_NAME', autocomplete: 'given-name' },
		{ key: 'lastName', label: 'ADDCHILD.LAST_NAME', autocomplete: 'family-name' },
	] as const;
	private readonly injector = inject(Injector);
	private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
	private readonly firstNameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

	public openNewChild(): void {
		this.editChild();
	}

	public editChild(child?: Child): void {
		this.editor.open(child);
		this.editorOpen.set(true);
		afterNextRender(() => this.firstNameInput()?.nativeElement.focus(), { injector: this.injector });
	}

	protected saveChild(): void {
		const request = this.editor.save(this.children());
		if (request) this.saveRequested.emit(request);
	}

	public deleteCurrentChild(): void {
		const child = this.editor.removable();
		if (child) this.deleteRequested.emit(child);
	}

	public collapseEditor(): void {
		if (!this.editorOpen()) return;
		this.editorOpen.set(false);
		afterNextRender(() => {
			if (document.activeElement === document.body) this.addButton()?.nativeElement.focus();
		}, { injector: this.injector });
	}
}
