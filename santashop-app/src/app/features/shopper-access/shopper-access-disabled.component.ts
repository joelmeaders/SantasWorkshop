import { ModalController } from '@santashop/core/ui';
import { input, ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

export const SHOPPER_ACCESS_MODAL_ID = 'shopper-access-disabled';

@Component({
	selector: 'app-shopper-access-disabled',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [TranslateModule],
	template: `
		<header class="shop-header">
			<div class="shop-toolbar">
				<span class="shop-title" id="shopper-access-title">{{ 'SHOPPER_ACCESS.TITLE' | translate }}</span>
			</div>
		</header>
		<div class="shop-content shop-padding">
			<p>{{ 'SHOPPER_ACCESS.HELP' | translate }}</p>
			<p class="support-email">{{ supportEmail }}</p>
			@if (hasActiveRegistration()) {
				<p>{{ 'SHOPPER_ACCESS.CANCELLATION' | translate }}</p>
			}
			<button class="shop-button" type="button" data-fill="outline" (click)="copyEmail()">{{ 'SHOPPER_ACCESS.COPY_EMAIL' | translate }}</button>
			<button class="shop-button" type="button" data-color="xmasred" (click)="close()">{{ 'SHOPPER_ACCESS.CLOSE' | translate }}</button>
			<p role="status">{{ (copyStatus() || '') | translate }}</p>
		</div>
	`,
	styles: `
		:host { display: flex; height: 100%; flex-direction: column; }
		.support-email { user-select: all; overflow-wrap: anywhere; font-weight: 700; }
	`,
})
export class ShopperAccessDisabledComponent {
	private readonly modal = inject(ModalController);
	public readonly hasActiveRegistration = input(false);
	public readonly supportEmail = 'president@denversantaclausshop.org';
	public readonly copyStatus = signal('');

	public async copyEmail(): Promise<void> {
		try {
			await navigator.clipboard.writeText(this.supportEmail);
			this.copyStatus.set('SHOPPER_ACCESS.COPIED');
		} catch {
			this.copyStatus.set('SHOPPER_ACCESS.COPY_FAILED');
		}
	}

	public async close(): Promise<void> {
		await this.modal.dismiss(undefined, 'close', SHOPPER_ACCESS_MODAL_ID);
	}
}
