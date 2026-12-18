import { AlertController, ModalController } from '@santashop/core/ui';
import { type Signal, type WritableSignal, DestroyRef, inject } from '@angular/core';
import type { Child } from '@santashop/models';
import { confirmAdminAction } from '../../preferences/admin-overlays';
import { AddEditChildModalComponent } from '../add-edit-child-modal/add-edit-child-modal.component';

export class ChildRoster {
	private readonly modalController = inject(ModalController);
	private readonly alertController = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);

	constructor(
		private readonly children: WritableSignal<Child[]>,
		private readonly disabled: Signal<boolean>,
		private readonly markRequiredFields: Signal<boolean>,
	) {}

	public async edit(child?: Child): Promise<void> {
		if (this.disabled()) return;
		const siblings = this.children();
		const modal = await this.modalController.create({
			component: AddEditChildModalComponent,
			componentProps: { child, siblings, markRequiredFields: this.markRequiredFields() },
		});
		await modal.present();
		const { role, data } = await modal.onDidDismiss<Child>();
		if (!data || !this.canApply(siblings)) return;
		if (role === 'add') this.children.set([...siblings, data]);
		if (role === 'edit') this.children.set([...siblings.filter(item => item.id !== data.id), data]);
	}

	public async remove(id: number): Promise<boolean> {
		const siblings = this.children();
		const child = siblings.find(item => item.id === id);
		if (this.disabled() || !child) return false;
		const confirmed = await confirmAdminAction(this.alertController, () => ({
			header: 'Are you sure?',
			subHeader: `${child.firstName} ${child.lastName}`,
		}), 'OK');
		if (!confirmed || !this.canApply(siblings)) return false;
		this.children.set(siblings.filter(item => item.id !== id));
		return true;
	}

	private canApply(siblings: Child[]): boolean {
		return !this.destroyRef.destroyed && !this.disabled() && siblings === this.children();
	}
}
