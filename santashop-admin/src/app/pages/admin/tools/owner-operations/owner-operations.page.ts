import { OwnerOperationRunner } from './owner-operation-runner';
import { FieldDirective } from '@santashop/core/ui';
import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { KeyValuePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

@Component({
	providers: [OwnerOperationRunner],
	selector: 'admin-owner-operations',
	templateUrl: './owner-operations.page.html',
	styleUrls: ['./owner-operations.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, KeyValuePipe, ReactiveFormsModule, HeaderComponent,
		FieldDirective, SelectDirective, OptionDirective,
	],
})
export class OwnerOperationsPage {
	protected readonly runner = inject(OwnerOperationRunner);
}
