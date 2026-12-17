import { PopoverController } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '@santashop/core/customer';
import { PublicMenuComponent } from '../public-menu/public-menu.component';
import { TranslateModule } from '@ngx-translate/core';

@Component({
	selector: 'app-internal-header',
	templateUrl: './internal-header.component.html',
	styleUrls: ['./internal-header.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [TranslateModule],
})
export class InternalHeaderComponent {
	private readonly authService = inject(AuthService);
	private readonly popoverController = inject(PopoverController);

	public readonly user = this.authService.currentUser;

	public async menu($event: Event): Promise<void> {
		const popover = await this.popoverController.create({
			component: PublicMenuComponent,
			event: $event,
		});
		await popover.present();
	}
}
