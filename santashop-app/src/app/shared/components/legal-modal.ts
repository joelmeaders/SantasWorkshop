import { ModalController } from '@santashop/core/ui';
import { inject } from '@angular/core';
import { ScrollRegionDirective } from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';

export const legalModalImports = [
	ScrollRegionDirective, TranslateModule,
];

export abstract class LegalModal {
	private readonly modalController = inject(ModalController);

	public onDismiss(): void {
		void this.modalController.dismiss();
	}
}
