import { ShopperReport } from './shopper-report';
import { inject, ChangeDetectionStrategy, Component } from '@angular/core';
import { reportImports } from '../report-actions.component';

@Component({
	providers: [ShopperReport],
	selector: 'admin-user',
	templateUrl: './user.page.html',
	styleUrls: ['./user.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [...reportImports],
})
export class UserPage {
	protected readonly report = inject(ShopperReport);
}
