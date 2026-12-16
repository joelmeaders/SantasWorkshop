import { AlertController, ModalController } from '@santashop/core/ui';
import { DestroyRef, inject, signal } from '@angular/core';
import type { Child } from '@santashop/models';

export abstract class FamilyEditor {
	protected readonly modalController = inject(ModalController);
	protected readonly alertController = inject(AlertController);
	private readonly destroyRef = inject(DestroyRef);
	private revision = 0;
	public readonly saving = signal(false);

	protected abstract updateChildren(change: (children: Child[]) => Child[]): void;

	public removeChild(id: number): void {
		if (!this.saving()) this.updateChildren((children) => children.filter((child) => child.id !== id));
	}

	public editChild(child: Child): void {
		if (!this.saving()) this.updateChildren((children) => [...children.filter((item) => item.id !== child.id), child]);
	}

	public addChild(child: Child): void {
		if (!this.saving()) this.updateChildren((children) => [...children, child]);
	}

	protected clearFamily(): void {
		this.revision++;
		this.saving.set(false);
	}

	protected currentFamily(): () => boolean {
		const revision = this.revision;
		return () => this.revision === revision && !this.destroyRef.destroyed;
	}

	protected async saveFamily(save: (current: () => boolean) => Promise<void>): Promise<void> {
		if (this.saving()) return;
		const current = this.currentFamily();
		this.saving.set(true);
		try {
			await save(current);
		} finally {
			if (current()) this.saving.set(false);
		}
	}
}
