import { InjectionToken, type Signal } from '@angular/core';
import type { PublicParameters, WaitingListSettings } from '@santashop/models';

export interface PublicParametersSource {
	readonly startupSettled: Signal<boolean>;
	readonly waitingListSettings: Signal<WaitingListSettings>;
	readonly publicParameters: Signal<PublicParameters | undefined>;
}

export const PUBLIC_PARAMETERS_SOURCE =
	new InjectionToken<PublicParametersSource>('public-parameters-source');
