import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import {
	AlertController, ModalController, IonItemDivider, IonLabel, IonBadge, IonButton, IonIcon,
	IonItem, IonNote, IonItemSliding, IonItemOptions, IonItemOption,
} from '@ionic/angular/standalone';
import { dateToCalendarString } from '@santashop/core/admin/firestore';
import type { Child } from '@santashop/models';
import { addIcons } from 'ionicons';
import { addCircle, createOutline, menuOutline, trashOutline } from 'ionicons/icons';
import { AdminCalendarDatePipe } from '../../preferences/admin-calendar-date.pipe';
import { confirmAdminAction } from '../../preferences/admin-overlays';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { AddEditChildModalComponent } from '../add-edit-child-modal/add-edit-child-modal.component';

@Component({
	selector: 'admin-manage-children',
	templateUrl: './manage-children.component.html',
	styleUrls: ['./manage-children.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminCalendarDatePipe, IonItemDivider, IonLabel, IonBadge, IonButton,
		IonIcon, IonItem, IonNote, IonItemSliding, IonItemOptions, IonItemOption,
	],
})
export class ManageChildrenComponent {
	public readonly calendarDate = dateToCalendarString;
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);

	public readonly children = input<Child[]>([]);
	public readonly disabled = input(false);
	public readonly markRequiredFields = input(false);

	public readonly adddedChild = output<Child>();
	public readonly editedChild = output<Child>();
	public readonly removedChild = output<number>();

	constructor() {
		addIcons({ addCircle, createOutline, menuOutline, trashOutline });
	}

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
		if (confirmed && !this.disabled() && this.children().includes(child)) this.removedChild.emit(childId);
	}
}
