import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createDefaultPublicParameters, defaultWaitingListSettings, type PublicParameters } from '@santashop/models';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PUBLIC_PARAMETERS_SOURCE } from '../tokens';
import { AppStateService } from './app-state.service';

function setup(): {
	state: AppStateService;
	publicParameters: WritableSignal<PublicParameters | undefined>;
	startupSettled: WritableSignal<boolean>;
} {
	const publicParameters = signal<PublicParameters | undefined>(undefined);
	const startupSettled = signal(false);
	const waitingListSettings = signal(defaultWaitingListSettings());
	TestBed.configureTestingModule({
		providers: [{ provide: PUBLIC_PARAMETERS_SOURCE, useValue: { publicParameters, startupSettled, waitingListSettings } }],
	});
	return { state: TestBed.inject(AppStateService), publicParameters, startupSettled };
}

describe('Operational settings', () => {
	it('keeps staff actions disabled without settings and applies each grant independently', () => {
		const { state, publicParameters } = setup();
		const flags = (): boolean[] => [state.preRegistrationEnabled(), state.onsiteRegistrationEnabled(),
			state.checkinEnabled(), state.allowCancelRegistration(), state.allowChangeRegistration()];
		const disabled = [false, false, false, false, false];
		expect(flags()).toEqual(disabled);
		expect(state.createAccountEnabled()).toBeUndefined();
		fc.assert(fc.property(fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), values => {
			const [preRegistrationEnabled, onsiteRegistrationEnabled, checkinEnabled,
				allowCancelRegistration, allowChangeRegistration, createAccountEnabled] = values;
			publicParameters.set({
				...createDefaultPublicParameters(), createAccountEnabled,
				admin: { preRegistrationEnabled, onsiteRegistrationEnabled, checkinEnabled, allowCancelRegistration, allowChangeRegistration },
			});
			expect([...flags(), state.createAccountEnabled()]).toEqual(values);
			publicParameters.set(undefined);
			expect(flags()).toEqual(disabled);
		}), { examples: [[Array(6).fill(true)], [Array(6).fill(false)]] });
	});

	it('waits for startup and prioritizes maintenance, weather, then closure', () => {
		const { state, publicParameters, startupSettled } = setup();
		const closed = { ...createDefaultPublicParameters(), registrationEnabled: false };
		const weather = { ...closed, weatherModeEnabled: true };
		publicParameters.set({ ...weather, maintenanceModeEnabled: true });
		expect(state.operationalNotice()).toBeUndefined();
		startupSettled.set(true);
		expect(state.operationalNotice()).toBe('maintenance');
		publicParameters.set(weather);
		expect(state.operationalNotice()).toBe('weather');
		publicParameters.set(closed);
		expect(state.operationalNotice()).toBe('registration-closed');
		publicParameters.set({ ...closed, registrationEnabled: true });
		expect(state.operationalNotice()).toBeUndefined();
	});

	it('updates localized messages without repeating an unchanged alert', () => {
		const { state, publicParameters } = setup();
		const settings = createDefaultPublicParameters();
		const globalAlert = { ...settings.globalAlert, messageEn: 'Alert' };
		publicParameters.set({ ...settings, globalAlert });
		expect(state.globalAlert()?.messageEn).toBe('Alert');
		publicParameters.set({ ...settings, globalAlert: { ...globalAlert }, messageEn: 'Hello', messageEs: 'Hola' });
		expect(state.messageDoc()).toEqual({ messageEn: 'Hello', messageEs: 'Hola' });
		expect(state.globalAlert()).toBe(globalAlert);
	});
});
