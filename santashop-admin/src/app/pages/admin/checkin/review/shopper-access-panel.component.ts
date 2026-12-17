import { ShopperAccess } from './shopper-access';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-shopper-access-panel',
	imports: [AdminDatePipe, AdminTextPipe],
	templateUrl: './shopper-access-panel.component.html',
	styleUrl: './shopper-access-panel.component.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShopperAccessPanelComponent {
	public readonly uid = input.required<string>();
	public readonly emailAddress = input<string>();
	public readonly canManageAccess = input.required<boolean>();
	protected readonly shopper = new ShopperAccess(this.uid, this.canManageAccess, this.emailAddress);
}
