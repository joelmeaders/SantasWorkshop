import { AlertController, ModalController } from '@santashop/core/ui';
import { deferred } from '../../../../../../test-helpers/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { OnSiteRegistration } from './on-site-registration';
import { Router } from '@angular/router';
import { StaffSession } from '../../../shared/services/staff-session';
import { CheckInService } from '../../../shared/services/check-in.service';

describe('OnSiteRegistration', () => {
	let registration: OnSiteRegistration;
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
				OnSiteRegistration,
				{ provide: CheckInService, useValue: { onSiteRegistration } },
				{
					provide: StaffSession,
					useValue: { setCheckIn, reset },
				},
				{ provide: ModalController, useValue: { create: createModal } },
				{ provide: AlertController, useValue: { create: createAlert } },
			],
		});

		registration = TestBed.inject(OnSiteRegistration);
	});

	it('ignores an earlier referral dialog and check-in result after resetting the form', async () => {
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		const selection = deferred<{ data: string }>();
		modal.onDidDismiss.mockReturnValueOnce(selection.promise);
		const choice = registration.chooseReferral();
		registration.reset();
		selection.resolve({ data: 'First school' });
		await choice;
		expect(registration.form.value.referral).toBeFalsy();

		const result = deferred<number>();
		onSiteRegistration.mockReturnValueOnce(result.promise);
		const saving = registration.submit();
		registration.reset();
		registration.form.patchValue({ firstName: 'Next' });
		result.resolve(4);
		await saving;
		expect(registration.form.value.firstName).toBe('Next');
		expect(setCheckIn).not.toHaveBeenCalled();
		expect(navigate).not.toHaveBeenCalled();
	});

	it('maintains children and records a referral selected through the modal', async () => {
		registration.setChildren([{ id: 2, firstName: 'Noah' } as never]);
		modal.onDidDismiss.mockResolvedValue({ data: 'School flyer' });

		await registration.chooseReferral();

		expect(registration.children()).toMatchObject([
			{ id: 2, firstName: 'Noah' },
		]);

		expect(registration.form.controls['referral'].value).toBe('School flyer');
		expect(registration.chosenReferrer()).toBe('School flyer');
	});

	it('routes capacity conflicts to the duplicate screen', async () => {
		onSiteRegistration.mockRejectedValue({ details: { code: 6 } });
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);

		await registration.submit();

		expect(reset).toHaveBeenCalledOnce();
		expect(navigate).toHaveBeenCalledWith([
			'/admin/checkin/duplicate',
			'onsite',
		]);
	});

	it('clears its form and local state when starting over', async () => {
		registration.form.controls['firstName'].setValue('Ada');
		registration.setChildren([{ id: 1 } as never]);
		registration.reset();

		expect(registration.form.controls['firstName'].value).toBeNull();
		expect(registration.children()).toEqual([]);
		expect(registration.chosenReferrer()).toBeNull();
	});
	it('retains the submission across lost responses and blocks concurrent clicks', async () => {
		vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
		const response = deferred<number>();
		registration.form.patchValue({
			firstName: 'Ada', lastName: 'Family', emailAddress: 'ada@example.test', zipCode: '00123', referral: 'School',
		});
		expect(registration.canSubmit()).toBe(false);
		registration.setChildren([{ id: 2 } as never]);
		expect(registration.canSubmit()).toBe(true);
		onSiteRegistration.mockReturnValueOnce(response.promise);
		const first = registration.submit();
		expect(registration.canSubmit()).toBe(false);
		await registration.submit();
		expect(onSiteRegistration).toHaveBeenCalledTimes(1);
		const original = onSiteRegistration.mock.calls[0][0];
		expect(original.mutationId).toEqual(expect.any(String));
		response.reject(new Error('Response lost'));
		await first;
		expect(registration.canSubmit()).toBe(true);
		onSiteRegistration.mockResolvedValue(1);
		await registration.submit();
		expect(onSiteRegistration.mock.calls[1][0]).toEqual(original);
		registration.reset();
		await registration.submit();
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
		await registration.submit();
		const oldId = onSiteRegistration.mock.calls[0][0].mutationId;
		expect(registration.form.enabled).toBe(true);
		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({
				message: expect.stringContaining(
					'Correct the registration details',
				),
			}),
		);
		await registration.submit();
		expect(onSiteRegistration.mock.calls[1][0].mutationId).not.toBe(oldId);
	});
	it('keeps the successful submission locked until confirmation navigation finishes', async () => {
		const navigation = deferred<boolean>();
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockReturnValueOnce(navigation.promise);
		onSiteRegistration.mockResolvedValue(1);
		const first = registration.submit();
		await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
		try {
			await registration.submit();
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
		await registration.submit();
		await registration.submit();
		expect(onSiteRegistration.mock.calls[1][0].mutationId).toBe(
			onSiteRegistration.mock.calls[0][0].mutationId,
		);
	});
});
