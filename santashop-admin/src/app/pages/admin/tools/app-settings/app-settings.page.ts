import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import {
	IonButton, IonContent, IonInput, IonItem, IonList, IonListHeader, IonSpinner, IonTextarea, IonToggle,
} from '@ionic/angular/standalone';
import { createDefaultPublicParameters, parsePublicParameters, PublicParametersSettingsResponse } from '@santashop/models';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { SettingsEditor } from './settings-editor';
import { WaitingListSettingsComponent } from './waiting-list-settings.component';

@Component({
	selector: 'admin-app-settings',
	templateUrl: './app-settings.page.html',
	styleUrl: './app-settings.page.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		WaitingListSettingsComponent, AdminTextPipe, ReactiveFormsModule, HeaderComponent,
		IonButton, IonContent, IonInput, IonItem, IonList, IonListHeader, IonSpinner, IonTextarea, IonToggle,
	],
})
export class AppSettingsPage extends SettingsEditor {
	public readonly language = inject(AdminLanguageService);
	private readonly defaults = createDefaultPublicParameters();
	public readonly form = this.builder.group({
		...this.defaults,
		admin: this.builder.group(this.defaults.admin),
		globalAlert: this.builder.group(this.defaults.globalAlert),
	});
	public readonly status = computed(() =>
		this.saved() ? this.language.text('Published version {{v0}}.', { v0: this.version() }) : '',
	);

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

	protected async request(expectedEtag?: string): Promise<PublicParametersSettingsResponse> {
		const response = expectedEtag === undefined
			? await this.service.read()
			: await this.service.publish({ settings: parsePublicParameters(this.form.getRawValue()), expectedEtag });
		this.form.reset(parsePublicParameters(response.settings));
		return response;
	}

	protected failure(error: unknown): string {
		const code = (error as { code?: string } | null)?.code;
		if (code === 'functions/aborted' || code === 'aborted') {
			return 'Settings changed since you loaded them. Your edits remain here. Copy your edits before selecting Discard edits and reload.';
		}
		return error instanceof Error ? error.message : 'Settings could not be saved or loaded. Your edits remain here.';
	}
}
