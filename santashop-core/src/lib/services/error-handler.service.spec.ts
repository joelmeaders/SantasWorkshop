import { AlertController, LoadingController } from '@santashop/core/ui';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ErrorHandlerService } from './error-handler.service';
import { AnalyticsWrapper } from './_analytics-wrapper';

describe('ErrorHandlerService', () => {
	let service: ErrorHandlerService;
	const log = vi.fn();
	const getTop = vi.fn();
	const create = vi.fn();
	beforeEach(() => {
		vi.resetAllMocks();
		TestBed.configureTestingModule({
			providers: [
				{
					provide: AnalyticsWrapper,
					useValue: { logEvent: vi.fn(), logErrorEvent: log },
				},
				{ provide: AlertController, useValue: { create } },
				{ provide: LoadingController, useValue: { getTop } },
			],
		});
		service = TestBed.inject(ErrorHandlerService);
	});

	it('respects alert visibility even if overlay dismissal or analytics fails', async () => {
		const error = {
			code: 'auth/invalid-credential',
			message: 'Invalid credentials',
			details: 'Please check your email address and password.',
		};
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				async (show, overlayFails, analyticsFails) => {
					const present = vi.fn();
					const dismiss = vi.fn();
					if (overlayFails)
						dismiss.mockRejectedValue(
							new Error('already dismissed'),
						);
					else dismiss.mockResolvedValue(true);
					getTop.mockResolvedValue({
						dismiss,
					});
					create.mockClear().mockResolvedValue({
						present,
						onDidDismiss: vi.fn().mockResolvedValue({ role: 'confirm' }),
					});
					log.mockClear();
					if (analyticsFails)
						log.mockImplementationOnce(() => {
							throw new Error('analytics unavailable');
						});
					await expect(
						service.handleError(error, undefined, show),
					).resolves.toBeUndefined();
					expect(dismiss).toHaveBeenCalledOnce();
					expect(log).toHaveBeenCalledExactlyOnceWith(
						error.code,
						error.message,
					);
					expect(create).toHaveBeenCalledTimes(show ? 1 : 0);
					expect(present).toHaveBeenCalledTimes(show ? 1 : 0);
					if (show) {
						expect(create).toHaveBeenCalledExactlyOnceWith(
							expect.objectContaining({ message: error.details }),
						);
						expect(dismiss).toHaveBeenCalledBefore(present);
					}
				},
			),
			{
				seed: 20261213,
				numRuns: 16,
				examples: [
					[true, false, false],
					[true, true, false],
					[false, false, true],
				],
			},
		);
	});
	it('shows the retry guidance for registration submission failures', async (): Promise<void> => {
		const present = vi.fn().mockResolvedValue(undefined);
		create.mockResolvedValue({
			present,
		});

		await service.completeRegistrationException({
			code: 'functions/internal',
			message: 'retry',
			details: 'details',
		});

		expect(create).toHaveBeenCalledWith(
			expect.objectContaining({ header: 'Please try submitting again.' }),
		);
		expect(present).toHaveBeenCalledOnce();
	});

	it('shows useful text for errors with missing or non-string details', async () => {
		const text = fc
			.string({ minLength: 1, maxLength: 40 })
			.map((value) => `Message ${value}`);
		const errorCase = fc.oneof(
			text.map((message) => ({ error: new Error(message), message })),
			fc
				.tuple(
					text,
					fc.constantFrom(
						undefined,
						null,
						{ reason: 'closed' },
						5,
						' ',
					),
				)
				.map(([message, details]) => ({
					error: {
						code: 'functions/failed-precondition',
						message,
						details,
					},
					message,
				})),
			fc
				.constantFrom(undefined, null, {}, { message: ' ' })
				.map((error) => ({
					error,
					message: 'An unexpected error occurred. Please try again.',
				})),
		);
		create.mockResolvedValue({
			present: vi.fn().mockResolvedValue(undefined),
			onDidDismiss: vi.fn().mockResolvedValue({}),
		});
		await fc.assert(
			fc.asyncProperty(errorCase, async ({ error, message }) => {
				create.mockClear();
				await service.handleError(error);
				const options = create.mock.calls[0][0];
				expect(options?.message).toBe(message);
				expect(options?.subHeader ?? '').not.toContain('undefined');
			}),
			{ seed: 20261210, numRuns: 60 },
		);
	});
});
