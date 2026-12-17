import { StaffChildDialog } from './staff-child-dialog';
import { FieldDirective } from '@santashop/core/ui';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { effect, input, Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { Child } from '@santashop/models';
import { nameFields } from '../../name-fields';

@Component({
	providers: [StaffChildDialog],
	selector: 'admin-add-edit-child-modal',
	templateUrl: './add-edit-child-modal.component.html',
	styleUrls: ['./add-edit-child-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, ReactiveFormsModule,
		FieldDirective,
	],
})
export class AddEditChildModalComponent {
	protected readonly dialog = inject(StaffChildDialog);

	public readonly child = input<Child>();
	public readonly siblings = input<readonly Child[]>([]);
	public readonly markRequiredFields = input(false);
	protected readonly childFields = [...nameFields, {
		key: 'dateOfBirth', label: 'Birth Date', min: null, max: null,
	}] as const;

	constructor() {
		effect(() => this.dialog.open(this.child()));
	}
}
