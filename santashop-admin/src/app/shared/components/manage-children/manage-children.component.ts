import { AlertController, ModalController } from '@santashop/core/ui';
import {
	ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, type ElementRef, inject, input, output, viewChild,
} from '@angular/core';
import { dateToCalendarString } from '@santashop/core/admin/firestore';
import type { Child } from '@santashop/models';
import { AdminCalendarDatePipe } from '../../preferences/admin-calendar-date.pipe';
import { confirmAdminAction } from '../../preferences/admin-overlays';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { AddEditChildModalComponent } from '../add-edit-child-modal/add-edit-child-modal.component';

@Component({
	schemas: [CUSTOM_ELEMENTS_SCHEMA],
	selector: 'admin-manage-children',
	templateUrl: './manage-children.component.html',
	styleUrls: ['./manage-children.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminCalendarDatePipe,
	],
})
export class ManageChildrenComponent {
	public readonly calendarDate = dateToCalendarString;
	private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);

	public readonly children = input<Child[]>([]);
	public readonly disabled = input(false);
	public readonly markRequiredFields = input(false);

	public readonly adddedChild = output<Child>();
	public readonly editedChild = output<Child>();
	public readonly removedChild = output<number>();

	public async addEditChild(child?: Child): Promise<void> {
		if (this.disabled()) return;
		const siblings = this.children();
		const modal = await this.modalController.create({
			component: AddEditChildModalComponent,
			componentProps: {
				child, siblings,
				markRequiredFields: this.markRequiredFields(),
			},
		});

		await modal.present();
		const result = await modal.onDidDismiss<Child>();
		if (!result.data || this.disabled() || siblings !== this.children()) return;
		if (result.role === 'add') this.adddedChild.emit(result.data);
		if (result.role === 'edit') this.editedChild.emit(result.data);
	}

	public async removeChild(childId: number): Promise<void> {
		const child = this.children().find((e) => e.id === childId);
		if (this.disabled() || !child) return;

		const confirmed = await confirmAdminAction(this.alertController, () => ({
			header: 'Are you sure?',
			subHeader: `${child.firstName} ${child.lastName}`,
		}), 'OK');
		if (!confirmed || this.disabled() || !this.children().includes(child)) return;
		this.removedChild.emit(childId);
		this.addButton()?.nativeElement.focus();
	}
}
