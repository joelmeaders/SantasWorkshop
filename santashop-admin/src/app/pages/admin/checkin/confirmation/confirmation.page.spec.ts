import { AuthService } from '@santashop/core/admin';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ConfirmationPage } from './confirmation.page';
import { CheckInContextService } from '../../../../shared/services/check-in-context.service';

describe('ConfirmationPage', () => {
	let component: ConfirmationPage;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				ConfirmationPage,
				{
					provide: AuthService,
					useValue: { currentUser$: of({ uid: 'staff-1' }) },
				},
			],
		});

		component = TestBed.inject(ConfirmationPage);
	});

	it('exposes the shared check-in state and clears it when leaving confirmation', () => {
		const context = TestBed.inject(CheckInContextService);
		const reset = vi.spyOn(context, 'reset');

		component.ionViewWillLeave();

		expect(component.checkin()).toBeUndefined();
		expect(reset).toHaveBeenCalledOnce();
	});
});
