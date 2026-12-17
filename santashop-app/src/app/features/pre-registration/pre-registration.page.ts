import { ShopperSession } from './shopper-session';
import { RouterOutlet } from '@angular/router';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { InternalHeaderComponent } from '../../shared/components/internal-header/internal-header.component';

@Component({
	providers: [ShopperSession],
	selector: 'app-pre-registration',
	templateUrl: './pre-registration.page.html',
	styleUrls: ['./pre-registration.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [InternalHeaderComponent, RouterOutlet],
})
export class PreRegistrationPage {
	protected readonly session = inject(ShopperSession);
}
