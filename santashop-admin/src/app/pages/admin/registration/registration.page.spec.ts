import { deferred } from '../../../../../../test-helpers/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { RegistrationPage } from './registration.page';
import { Router } from '@angular/router';
import { AlertController, ModalController } from '@ionic/angular/standalone';
import { CheckInContextService } from '../../../shared/services/check-in-context.service';
import { CheckInService } from '../../../shared/services/check-in.service';

describe('RegistrationPage', () => {
	let component: RegistrationPage;
	const onSiteRegistration = vi.fn();
	const setCheckIn = vi.fn();
	const reset = vi.fn();
	const modal = {
		present: vi.fn().mockResolvedValue(undefined),
		onDidDismiss: vi.fn().mockResolvedValue({ data: undefined }),
	};
	const createModal = vi.fn().mockResolvedValue(modal);
	const alert = {
		present: vi.fn().mockResolvedValue(undefined),
		onDidDismiss: vi.fn().mockResolvedValue(undefined),
	};
	const createAlert = vi.fn().mockResolvedValue(alert);

	beforeEach(() => {
		vi.clearAllMocks();
		onSiteRegistration.mockReset();
		modal.onDidDismiss.mockResolvedValue({ data: undefined });
		TestBed.configureTestingModule({
			providers: [
				RegistrationPage,
				{ provide: CheckInService, useValue: { onSiteRegistration } },
				{
					provide: CheckInContextService,
					useValue: { setCheckIn, reset },
				},
				{ provide: ModalController, useValue: { create: createModal } },
				{ provide: AlertController, useValue: { create: createAlert } },
			],
		});

		component = TestBed.inject(RegistrationPage);
	});

	it('ignores an earlier referral dialog and check-in result after leaving the form', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		const selection = deferred<{ data: string }>();
		modal.onDidDismiss.mockReturnValueOnce(selection.promise);
		const choice = component.chooseReferral();
		component.ionViewWillLeave();
		selection.resolve({ data: 'First school' });
		await choice;
		expect(component.form.value.referral).toBeFalsy();

		const result = deferred<number>();
		onSiteRegistration.mockReturnValueOnce(result.promise);
		const saving = component.checkIn();
		component.ionViewWillLeave();
		component.form.patchValue({ firstName: 'Next' });
		result.resolve(4);
		await saving;
		expect(component.form.value.firstName).toBe('Next');
		expect(setCheckIn).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
	});

	it('maintains children and records a referral selected through the modal', async () => {
		await component.addChild({ id: 1, firstName: 'Ava' } as never);
		await component.editChild({ id: 1, firstName: 'Ada' } as never);
		await component.addChild({ id: 2, firstName: 'Noah' } as never);
		await component.removeChild(1);
		modal.onDidDismiss.mockResolvedValue({ data: 'School flyer' });

		await component.chooseReferral();

		expect(component.children()).toMatchObject([
			{ id: 2, firstName: 'Noah' },
		]);

		expect(component.form.controls['referral'].value).toBe('School flyer');
		expect(component.chosenReferrer()).toBe('School flyer');
	});

	it('routes capacity conflicts to the duplicate screen', async () => {
		onSiteRegistration.mockRejectedValue({ details: { code: 6 } });
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);

		await component.checkIn();

		expect(reset).toHaveBeenCalledOnce();
		expect(navigate).toHaveBeenCalledWith([
			'/admin/checkin/duplicate',
			'onsite',
		]);
	});

	it('clears its form and local state when leaving the page', async () => {
		component.form.controls['firstName'].setValue('Ada');
		await component.addChild({ id: 1 } as never);
		component.ionViewWillLeave();

		expect(component.form.controls['firstName'].value).toBeNull();
		expect(component.children()).toEqual([]);
		expect(component.chosenReferrer()).toBe('None Selected');
	});
	it('retains the submission across lost responses and blocks concurrent clicks', async () => {
		vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		const response = deferred<number>();
		onSiteRegistration.mockReturnValueOnce(response.promise);
		const first = component.checkIn();
		await component.checkIn();
		expect(onSiteRegistration).toHaveBeenCalledTimes(1);
		const original = onSiteRegistration.mock.calls[0][0];
		expect(original.mutationId).toEqual(expect.any(String));
		response.reject(new Error('Response lost'));
		await first;
		onSiteRegistration.mockResolvedValue(1);
		await component.checkIn();
		expect(onSiteRegistration.mock.calls[1][0]).toEqual(original);
		component.reset();
		await component.checkIn();
		expect(onSiteRegistration.mock.calls[2][0].mutationId).not.toBe(
			original.mutationId,
		);
	});
	it('allows correction after a definite validation rejection with a new submission ID', async () => {
		vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		onSiteRegistration
			.mockRejectedValueOnce({
				code: 'functions/invalid-argument',
				message: 'Invalid family details',
			})
			.mockResolvedValue(1);
		await component.checkIn();
		const oldId = onSiteRegistration.mock.calls[0][0].mutationId;
		expect(component.form.enabled).toBe(true);
		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({
				message: expect.stringContaining(
					'Correct the registration details',
				),
			}),
		);
		await component.checkIn();
		expect(onSiteRegistration.mock.calls[1][0].mutationId).not.toBe(oldId);
	});
	it('keeps the successful submission locked until confirmation navigation finishes', async () => {
		const navigation = deferred<boolean>();
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockReturnValueOnce(navigation.promise);
		onSiteRegistration.mockResolvedValue(1);
		const first = component.checkIn();
		await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
		try {
			await component.checkIn();
			expect(onSiteRegistration).toHaveBeenCalledTimes(1);
		} finally {
			navigation.resolve(true);
			await first;
		}
	});
	it('reuses the saved submission if navigation fails after the backend succeeds', async () => {
		vi.spyOn(TestBed.inject(Router), 'navigate')
			.mockRejectedValueOnce(new Error('Navigation failed'))
			.mockResolvedValue(true);
		onSiteRegistration.mockResolvedValue(1);
		await component.checkIn();
		await component.checkIn();
		expect(onSiteRegistration.mock.calls[1][0].mutationId).toBe(
			onSiteRegistration.mock.calls[0][0].mutationId,
		);
	});
});
