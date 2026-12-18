import { computed, inject, Injectable } from '@angular/core';
import { PUBLIC_PARAMETERS_SOURCE } from '../tokens';

@Injectable({ providedIn: 'root' })
export class AppStateService {
	private readonly source = inject(PUBLIC_PARAMETERS_SOURCE);
	private readonly settings = this.source.publicParameters;
	public readonly waitingListSettings = this.source.waitingListSettings;

	// Until settings are available, staff actions stay disabled.
	public readonly preRegistrationEnabled = computed(() => !!this.settings()?.admin.preRegistrationEnabled);
	public readonly onsiteRegistrationEnabled = computed(() => !!this.settings()?.admin.onsiteRegistrationEnabled);
	public readonly checkinEnabled = computed(() => !!this.settings()?.admin.checkinEnabled);
	public readonly allowCancelRegistration = computed(() => !!this.settings()?.admin.allowCancelRegistration);
	public readonly allowChangeRegistration = computed(() => !!this.settings()?.admin.allowChangeRegistration);
	public readonly createAccountEnabled = computed(() => this.settings()?.createAccountEnabled);
	public readonly globalAlert = computed(() => this.settings()?.globalAlert, {
		equal: (before, after) => JSON.stringify(before) === JSON.stringify(after),
	});
	public readonly messageDoc = computed(() => {
		const settings = this.settings();
		if (settings) return { messageEn: settings.messageEn, messageEs: settings.messageEs };
		return undefined;
	});

	public readonly operationalNotice = computed(() => {
		if (!this.source.startupSettled()) return undefined;
		const settings = this.settings();
		if (!settings) return undefined;
		if (settings.maintenanceModeEnabled) return 'maintenance';
		if (settings.weatherModeEnabled) return 'weather';
		return settings.registrationEnabled ? undefined : 'registration-closed';
	});
}
