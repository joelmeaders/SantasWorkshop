import { AlertController, LoadingController } from '@santashop/core/ui';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { RegistrationEmail } from './registration-email';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';
import { LookupService } from '../../../../shared/services/lookup.service';

describe('RegistrationEmail', () => {
	let delivery: RegistrationEmail;
	const getSearchIndexByEmailAddress = vi.fn();
	const callable = vi.fn();
	const callableWrapper = vi.fn().mockReturnValue(callable);
	const loading = { present: vi.fn().mockResolvedValue(undefined) };
	const createLoading = vi.fn().mockResolvedValue(loading);
	const getTop = vi.fn().mockResolvedValue({});
	const dismiss = vi.fn().mockResolvedValue(true);
	const presentedAlerts: {
		present: ReturnType<typeof vi.fn>;
		onDidDismiss: ReturnType<typeof vi.fn>;
	}[] = [];
	const createAlert = vi.fn(async () => {
		const alert = {
			present: vi.fn().mockResolvedValue(undefined),
			onDidDismiss: vi.fn().mockResolvedValue(undefined),
		};
		presentedAlerts.push(alert);
		return alert;
	});

	beforeEach(() => {
		getSearchIndexByEmailAddress.mockReset();
		getSearchIndexByEmailAddress.mockResolvedValue(undefined);
		callable.mockReset();
		callable.mockResolvedValue({ data: 1 });
		callableWrapper.mockClear();
		loading.present.mockClear();
		createLoading.mockClear();
		getTop.mockClear();
		dismiss.mockClear();
		presentedAlerts.length = 0;
		createAlert.mockClear();
		TestBed.configureTestingModule({
			providers: [
				RegistrationEmail,
				{
					provide: LookupService,
					useValue: { getSearchIndexByEmailAddress },
				},
				{ provide: FunctionsWrapper, useValue: { callableWrapper } },
				{ provide: AlertController, useValue: { create: createAlert } },
				{
					provide: LoadingController,
					useValue: { create: createLoading, getTop, dismiss },
				},
			],
		});

		delivery = TestBed.inject(RegistrationEmail);
	});

	it('queues one request per send gesture even if the form is submitted twice while busy', async () => {
		getSearchIndexByEmailAddress.mockResolvedValue({ customerId: 'customer-1', emailAddress: 'a@example.test' });
		delivery.form.patchValue({ emailAddress: 'a@example.test' });
		const first = delivery.searchAndSend();
		const second = delivery.searchAndSend();
		await Promise.all([first, second]);
		expect(callable).toHaveBeenCalledExactlyOnceWith({ customerId: 'customer-1' });
		expect(getSearchIndexByEmailAddress).toHaveBeenCalledOnce();
	});

	it('shows a not-found alert and does not send an email without a search index', async () => {
		delivery.form.controls['emailAddress'].setValue(
			'MISSING@EXAMPLE.TEST',
		);

		await delivery.searchAndSend();

		expect(getSearchIndexByEmailAddress).toHaveBeenCalledWith(
			'missing@example.test',
		);
		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({ header: 'Not Found' }),
		);
		expect(callable).not.toHaveBeenCalled();
		expect(dismiss).toHaveBeenCalledOnce();
	});

	it('looks up, sends, clears the form, and confirms a registration email', async () => {
		delivery.form.controls['emailAddress'].setValue('FAMILY@EXAMPLE.TEST');
		getSearchIndexByEmailAddress.mockResolvedValue({
				customerId: 'customer-1',
				emailAddress: 'family@example.test',
			});

		await delivery.searchAndSend();

		expect(callableWrapper).toHaveBeenCalledWith(
			'callableResendRegistrationEmail',
		);
		expect(callable).toHaveBeenCalledWith({ customerId: 'customer-1' });
		expect(createAlert).toHaveBeenLastCalledWith(
			expect.objectContaining({
				header: 'Email queued for sending',
				message:
					'The registration email is queued for family@example.test. Delivery has not yet been confirmed.',
			}),
		);
		expect(delivery.form.controls['emailAddress'].value).toBeNull();
		expect(dismiss).toHaveBeenCalledTimes(2);
	});

	it('reports lookup and delivery errors while always dismissing active loaders', async () => {
		delivery.form.controls['emailAddress'].setValue('family@example.test');
		getSearchIndexByEmailAddress.mockRejectedValue({ details: 'Lookup unavailable' });

		await delivery.searchAndSend();
		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error - could not find customer',
			}),
		);

		getSearchIndexByEmailAddress.mockResolvedValue({ customerId: 'customer-1' });
		callable.mockRejectedValue({ message: 'Delivery unavailable' });
		await delivery.searchAndSend();

		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error - could not send email',
			}),
		);
		expect(dismiss).toHaveBeenCalledTimes(3);
	});

	it('resets the entry form on demand', () => {
		delivery.form.controls['emailAddress'].setValue('family@example.test');
		delivery.reset();
		expect(delivery.form.controls['emailAddress'].value).toBeNull();
	});
	it('recovers a known queue job without an active registration search index', async () => {
		delivery.form.patchValue({
			emailAddress: '',
			recoverQueueId: 'failed-cancellation',
			acknowledgeUncertainDelivery: true,
		});
		await delivery.searchAndSend();
		expect(getSearchIndexByEmailAddress).not.toHaveBeenCalled();
		expect(callable).toHaveBeenCalledWith({
			recoverQueueId: 'failed-cancellation',
			acknowledgeUncertainDelivery: true,
		});
	});
	it('retains targeted recovery details after an uncertain response and forwards explicit acknowledgement', async () => {
		delivery.form.patchValue({
			emailAddress: 'family@example.test',
			recoverQueueId: 'failed-job-1',
			acknowledgeUncertainDelivery: true,
		});
		getSearchIndexByEmailAddress.mockResolvedValue({ customerId: 'customer-1' });
		callable.mockRejectedValueOnce(new Error('Lost response'));
		await delivery.searchAndSend();
		expect(delivery.form.controls['recoverQueueId'].value).toBe(
			'failed-job-1',
		);
		await delivery.searchAndSend();
		expect(callable).toHaveBeenNthCalledWith(1, {
			recoverQueueId: 'failed-job-1',
			acknowledgeUncertainDelivery: true,
		});
		expect(callable.mock.calls[1]).toEqual(callable.mock.calls[0]);
	});
});
