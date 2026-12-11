import { createAdminAlert } from '../../preferences/admin-overlays';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import {
	Component,
	ChangeDetectionStrategy,
	inject,
	output,
	input,
} from '@angular/core';
import {
	AlertController,
	ModalController,
	IonItemDivider,
	IonLabel,
	IonBadge,
	IonButton,
	IonIcon,
	IonItem,
	IonNote,
	IonItemSliding,
	IonItemOptions,
	IonItemOption,
} from '@ionic/angular/standalone';
import { Child } from '@santashop/models';
import { AddEditChildModalComponent } from '../add-edit-child-modal/add-edit-child-modal.component';
import { AdminCalendarDatePipe } from '../../preferences/admin-calendar-date.pipe';
import { dateToCalendarString } from '@santashop/core/admin/firestore';
import { addIcons } from 'ionicons';
import {
	addCircle,
	createOutline,
	menuOutline,
	trashOutline,
} from 'ionicons/icons';

@Component({
	selector: 'admin-manage-children',
	templateUrl: './manage-children.component.html',
	styleUrls: ['./manage-children.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		AdminCalendarDatePipe,
		IonItemDivider,
		IonLabel,
		IonBadge,
		IonButton,
		IonIcon,
		IonItem,
		IonNote,
		IonItemSliding,
		IonItemOptions,
		IonItemOption,
	],
})
export class ManageChildrenComponent {
	public readonly calendarDate = dateToCalendarString;
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);

	public readonly children = input<Child[]>([]);
	public readonly markRequiredFields = input(false);

	public readonly adddedChild = output<Child>();
	public readonly editedChild = output<Child>();
	public readonly removedChild = output<number>();

	constructor() {
		addIcons({ addCircle, createOutline, menuOutline, trashOutline });
	}

	public async addEditChild(child?: Child): Promise<void> {
		const modal = await this.modalController.create({
			component: AddEditChildModalComponent,
			componentProps: {
				child,
				markRequiredFields: this.markRequiredFields(),
			},
		});

		await modal.present();
		const result = await modal.onDidDismiss();
		if (!result.data || result.role === 'cancelled') return;

		if (result.role === 'add') {
			this.adddedChild.emit(result.data);
		} else {
			this.editedChild.emit(result.data);
		}
	}

	public async removeChild(childId: number): Promise<void> {
		const child = this.children().find((e) => e.id === childId);
		if (!child) return;

		const alert = await createAdminAlert(this.alertController, () => ({
			header: 'Are you sure?',
			subHeader: `${child.firstName} ${child.lastName}`,
			message: 'Delete this child from the registration?',
			buttons: [
				{
					text: 'Cancel',
					role: 'cancel',
					cssClass: '',
				},
				{
					text: 'OK',
					role: 'confirm',
					cssClass: '',
				},
			],
		}));

		await alert.present();
		const result = await alert.onDidDismiss();
		if (result.role === 'cancel') return;

		this.removedChild.emit(childId);
	}
}
