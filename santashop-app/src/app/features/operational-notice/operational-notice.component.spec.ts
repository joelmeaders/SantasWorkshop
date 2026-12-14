import { TestBed } from '@angular/core/testing';
import { AppStateService, AuthService } from '@santashop/core/customer';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OperationalNoticeComponent } from './operational-notice.component';

describe('OperationalNoticeComponent', () => {
	const messageDoc$ = new BehaviorSubject({
		messageEn: 'Registration is paused.',
		messageEs: 'El registro está en pausa.',
	});
	let currentLanguage = 'en';

	beforeEach(() => {
		currentLanguage = 'en';
		messageDoc$.next({
			messageEn: 'Registration is paused.',
			messageEs: 'El registro está en pausa.',
		});
		TestBed.configureTestingModule({
			providers: [
				OperationalNoticeComponent,
				{
					provide: AuthService,
					useValue: { currentUser$: new BehaviorSubject(null) },
				},
				{ provide: AppStateService, useValue: { messageDoc$, waitingListSettings$: of({ joiningEnabled: false, emailSendingEnabled: false }) } },
				{
					provide: TranslateService,
					useValue: {
						getCurrentLang: vi.fn(() => currentLanguage),
					},
				},
			],
		});
	});

	it('selects the image for each operating mode', () => {
		const component = TestBed.inject(OperationalNoticeComponent);

		component.mode = 'maintenance';
		expect(component.image).toBe('assets/images/maintenance.png');
		component.mode = 'weather';
		expect(component.image).toBe('assets/images/bad-weather.png');
		component.mode = 'registration-closed';
		expect(component.image).toBe('assets/images/registration-closed.png');
	});

	it('uses the active language for the live operational message', async () => {
		const component = TestBed.inject(OperationalNoticeComponent);

		expect(component.message()).toBe('Registration is paused.');
		currentLanguage = 'es';
		messageDoc$.next({
			messageEn: 'Registration is paused.',
			messageEs: 'El registro está en pausa.',
		});
		expect(component.message()).toBe('El registro está en pausa.');
	});

	it('suppresses an empty message', async () => {
		messageDoc$.next({ messageEn: '', messageEs: '' });
		const component = TestBed.inject(OperationalNoticeComponent);

		expect(component.message()).toBeNull();
	});
});
