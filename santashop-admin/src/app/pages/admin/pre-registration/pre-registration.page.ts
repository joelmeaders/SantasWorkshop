import { StaffPreRegistration } from './staff-pre-registration';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { registrationImports } from '../staff-registration';

@Component({
	providers: [StaffPreRegistration],
	selector: 'admin-pre-registration',
	templateUrl: '../staff-registration.html',
	styleUrls: ['./pre-registration.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: registrationImports,
})
export class PreRegistrationPage {
	public readonly registration = inject(StaffPreRegistration);
}
