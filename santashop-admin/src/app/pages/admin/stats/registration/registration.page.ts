import { RegistrationReport } from './registration-report';
import { inject, ChangeDetectionStrategy, Component } from '@angular/core';
import { reportImports } from '../report-actions.component';
import { AdminNumberPipe } from '../../../../shared/preferences/admin-number.pipe';

@Component({
	providers: [RegistrationReport],
	selector: 'admin-registration',
	templateUrl: './registration.page.html',
	styleUrls: ['./registration.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [...reportImports, AdminNumberPipe],
})
export class RegistrationPage {
	protected readonly report = inject(RegistrationReport);
}
