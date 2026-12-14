import { Injectable, OnDestroy, inject } from '@angular/core';
import { ModalController } from '@ionic/angular/standalone';
import { Subject, concatMap, distinctUntilChanged, merge } from 'rxjs';
import { AppStateService } from '@santashop/core/customer';
import {
	OperationalNoticeComponent, type OperationalNoticeMode,
} from '../../features/operational-notice/operational-notice.component';

@Injectable({ providedIn: 'root' })
export class ApplicationService implements OnDestroy {
	private readonly modals = inject(ModalController);
	private readonly changes = new Subject<OperationalNoticeMode | undefined>();
	private active?: { mode: OperationalNoticeMode; modal: HTMLIonModalElement };

	// Serialize presentation and dismissal, including changes that arrive during an animation.
	private readonly notices = merge(inject(AppStateService).operationalNotice$, this.changes).pipe(
		distinctUntilChanged(),
		concatMap((mode) => this.openModal(mode).catch((error: unknown) => {
			console.error('Operational notice could not update.', error);
		})),
	).subscribe();

	public ngOnDestroy(): void {
		this.notices.unsubscribe();
	}

	public setModal(mode?: OperationalNoticeMode): void {
		this.changes.next(mode);
	}

	public async openModal(mode?: OperationalNoticeMode): Promise<void> {
		if (this.active?.mode === mode) return;
		await this.closeExistingModals();
		if (!mode) return;

		const modal = await this.modals.create({
			component: OperationalNoticeComponent,
			componentProps: { mode },
			backdropDismiss: false,
			keyboardClose: false,
			cssClass: 'disabled-backdrop',
		});
		await modal.present();
		this.active = { mode, modal };
	}

	public async closeExistingModals(): Promise<void> {
		// Another dialog can cover our notice. Dismiss only the notice we own or inherited.
		const owned = this.active?.modal;
		const modal = owned ?? await this.modals.getTop();
		if (modal && (owned || modal.component === OperationalNoticeComponent)) await modal.dismiss();
		this.active = undefined;
	}
}
