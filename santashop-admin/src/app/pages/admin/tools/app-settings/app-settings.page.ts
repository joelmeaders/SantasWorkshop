import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { PublicSettings } from './settings-editor';
import { WaitingListSettingsComponent } from './waiting-list-settings.component';

@Component({
	providers: [PublicSettings],
	selector: 'admin-app-settings',
	templateUrl: './app-settings.page.html',
	styleUrl: './app-settings.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		WaitingListSettingsComponent, AdminTextPipe, ReactiveFormsModule, HeaderComponent,
		FieldDirective,
	],
})
export class AppSettingsPage {
	protected readonly settings = inject(PublicSettings);

	protected readonly customerFlags = [
		['registrationEnabled', 'Registration enabled'],
		['createAccountEnabled', 'Account creation enabled'],
		['maintenanceModeEnabled', 'Maintenance mode enabled'],
		['weatherModeEnabled', 'Weather mode enabled'],
	] as const;
	protected readonly adminFlags = [
		['checkinEnabled', 'Check-in enabled'],
		['onsiteRegistrationEnabled', 'On-site registration enabled'],
		['preRegistrationEnabled', 'Pre-registration enabled'],
		['allowCancelRegistration', 'Allow registration cancellation'],
		['allowChangeRegistration', 'Allow appointment changes'],
	] as const;
	protected readonly languages = [
		{ message: 'messageEn', title: 'titleEn', customer: 'Customer message (English)', alert: 'Alert message (English)', heading: 'Alert title (English)' },
		{ message: 'messageEs', title: 'titleEs', customer: 'Customer message (Spanish)', alert: 'Alert message (Spanish)', heading: 'Alert title (Spanish)' },
	];

	constructor() {
		void this.settings.reload();
	}
}
