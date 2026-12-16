import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ResendEmailPage } from './resend-email.page';
import { AlertController, LoadingController } from '@ionic/angular/standalone';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';
import { LookupService } from '../../../../shared/services/lookup.service';
import { of, throwError } from 'rxjs';

describe('ResendEmailPage', () => {
	let component: ResendEmailPage;
	const getSearchIndexByEmailAddress$ = vi.fn();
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
		getSearchIndexByEmailAddress$.mockReset();
		getSearchIndexByEmailAddress$.mockReturnValue(of(undefined));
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
				ResendEmailPage,
				{
					provide: LookupService,
					useValue: { getSearchIndexByEmailAddress$ },
				},
				{ provide: FunctionsWrapper, useValue: { callableWrapper } },
				{ provide: AlertController, useValue: { create: createAlert } },
				{
					provide: LoadingController,
					useValue: { create: createLoading, getTop, dismiss },
				},
			],
		});

		component = TestBed.inject(ResendEmailPage);
	});

	it('queues one request per send gesture even if the form is submitted twice while busy', async () => {
		getSearchIndexByEmailAddress$.mockReturnValue(of({ customerId: 'customer-1', emailAddress: 'a@example.test' }));
		component.form.patchValue({ emailAddress: 'a@example.test' });
		const first = component.searchAndSend();
		const second = component.searchAndSend();
		await Promise.all([first, second]);
		expect(callable).toHaveBeenCalledExactlyOnceWith({ customerId: 'customer-1' });
		expect(getSearchIndexByEmailAddress$).toHaveBeenCalledOnce();
	});

	it('shows a not-found alert and does not send an email without a search index', async () => {
		component.form.controls['emailAddress'].setValue(
			'MISSING@EXAMPLE.TEST',
		);

		await component.searchAndSend();

		expect(getSearchIndexByEmailAddress$).toHaveBeenCalledWith(
			'missing@example.test',
		);
		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({ header: 'Not Found' }),
		);
		expect(callable).not.toHaveBeenCalled();
		expect(dismiss).toHaveBeenCalledOnce();
	});

	it('looks up, sends, clears the form, and confirms a registration email', async () => {
		component.form.controls['emailAddress'].setValue('FAMILY@EXAMPLE.TEST');
		getSearchIndexByEmailAddress$.mockReturnValue(
			of({
				customerId: 'customer-1',
				emailAddress: 'family@example.test',
			}),
		);

		await component.searchAndSend();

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
		expect(component.form.controls['emailAddress'].value).toBeNull();
		expect(dismiss).toHaveBeenCalledTimes(2);
	});

	it('reports lookup and delivery errors while always dismissing active loaders', async () => {
		component.form.controls['emailAddress'].setValue('family@example.test');
		getSearchIndexByEmailAddress$.mockReturnValue(
			throwError(() => ({ details: 'Lookup unavailable' })),
		);

		await component.searchAndSend();
		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error - could not find customer',
			}),
		);

		getSearchIndexByEmailAddress$.mockReturnValue(
			of({ customerId: 'customer-1' }),
		);
		callable.mockRejectedValue({ message: 'Delivery unavailable' });
		await component.searchAndSend();

		expect(createAlert).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Error - could not send email',
			}),
		);
		expect(dismiss).toHaveBeenCalledTimes(3);
	});

	it('resets the entry form on demand', () => {
		component.form.controls['emailAddress'].setValue('family@example.test');
		component.reset();
		expect(component.form.controls['emailAddress'].value).toBeNull();
	});
	it('recovers a known queue job without an active registration search index', async () => {
		component.form.patchValue({
			emailAddress: '',
			recoverQueueId: 'failed-cancellation',
			acknowledgeUncertainDelivery: true,
		});
		await component.searchAndSend();
		expect(getSearchIndexByEmailAddress$).not.toHaveBeenCalled();
		expect(callable).toHaveBeenCalledWith({
			recoverQueueId: 'failed-cancellation',
			acknowledgeUncertainDelivery: true,
		});
	});
	it('retains targeted recovery details after an uncertain response and forwards explicit acknowledgement', async () => {
		component.form.patchValue({
			emailAddress: 'family@example.test',
			recoverQueueId: 'failed-job-1',
			acknowledgeUncertainDelivery: true,
		});
		getSearchIndexByEmailAddress$.mockReturnValue(
			of({ customerId: 'customer-1' }),
		);
		callable.mockRejectedValueOnce(new Error('Lost response'));
		await component.searchAndSend();
		expect(component.form.controls['recoverQueueId'].value).toBe(
			'failed-job-1',
		);
		await component.searchAndSend();
		expect(callable).toHaveBeenNthCalledWith(1, {
			recoverQueueId: 'failed-job-1',
			acknowledgeUncertainDelivery: true,
		});
		expect(callable.mock.calls[1]).toEqual(callable.mock.calls[0]);
	});
});
