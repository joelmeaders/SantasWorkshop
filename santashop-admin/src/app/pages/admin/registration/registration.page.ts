import { OnSiteRegistration } from './on-site-registration';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { registrationImports } from '../staff-registration';

@Component({
	providers: [OnSiteRegistration],
	selector: 'admin-registration',
	templateUrl: '../staff-registration.html',
	styleUrls: ['./registration.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: registrationImports,
})
export class RegistrationPage {
	public readonly registration = inject(OnSiteRegistration);
}
