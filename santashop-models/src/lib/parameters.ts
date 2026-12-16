import type { GlobalAlert } from './global-alert';

export interface PublicParameters {
	registrationEnabled: boolean;
	maintenanceModeEnabled: boolean;
	weatherModeEnabled: boolean;
	createAccountEnabled: boolean;
	messageEn: string;
	messageEs: string;
	admin: {
		checkinEnabled: boolean;
		onsiteRegistrationEnabled: boolean;
		preRegistrationEnabled: boolean;
		allowCancelRegistration: boolean;
		allowChangeRegistration: boolean;
	};
	globalAlert: GlobalAlert;
}
