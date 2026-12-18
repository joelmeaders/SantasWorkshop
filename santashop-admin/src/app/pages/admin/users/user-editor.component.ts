import { StaffAccountEditor } from './staff-account-editor';
import { FieldDirective } from '@santashop/core/ui';
import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { input, ChangeDetectionStrategy, Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { type StaffAccount } from '@santashop/models';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-user-editor',
	templateUrl: './user-editor.component.html',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, ReactiveFormsModule,
		FieldDirective, SelectDirective, OptionDirective,
	],
})
export class UserEditorComponent {
	public readonly account = input<StaffAccount>();
	public readonly isOwner = input(false);
	protected readonly editor = new StaffAccountEditor(this.account, this.isOwner);
}
