import { AuthService } from '@santashop/core/admin';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ConfirmationPage } from './confirmation.page';
import { StaffSession } from '../../../../shared/services/staff-session';

describe('ConfirmationPage', () => {
	let component: ConfirmationPage;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				ConfirmationPage,
				StaffSession,
				{ provide: AuthService, useValue: { uid$: of('staff-1') } },
			],
		});

		component = TestBed.inject(ConfirmationPage);
	});

	it('exposes the shared check-in state and clears it when leaving confirmation', () => {
		const context = TestBed.inject(StaffSession);
		context.setCheckIn(4, 'desk-1');
		expect(component.checkin()).toEqual({ count: 4, code: 'desk-1' });

		component.ngOnDestroy();

		expect(component.checkin()).toBeUndefined();
		expect(context.checkin()).toBeUndefined();
	});
});
