import * as fc from 'fast-check';

import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import {
	provideTranslateServiceMock,
	createAppStateServiceMock,
	provideCustomerAnalyticsMock,
	provideCustomerAuthMock,
	provideCustomerFunctionsMock,
} from '../../test-helpers';

import { HomePage } from './home.page';
import { LoadingController } from '@ionic/angular/standalone';
import {
	AnalyticsWrapper,
	AppStateService,
	ErrorHandlerService,
} from '@santashop/core/customer';
import { BehaviorSubject } from 'rxjs';
import { AuthService } from '@santashop/core/customer';

describe('HomePage', () => {
	let component: HomePage;

	const queryParamMap$ = new BehaviorSubject(convertToParamMap({}));
	const routeStub = {
		snapshot: { queryParamMap: convertToParamMap({}) },
		queryParamMap: queryParamMap$,
	};

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				HomePage,
				{
					provide: AppStateService,
					useFactory: createAppStateServiceMock,
				},

				provideCustomerAnalyticsMock(),
				provideCustomerAuthMock(),
				provideCustomerFunctionsMock(),
				{
					provide: ErrorHandlerService,
					useValue: {
						handleError: vi
							.fn()
							.mockName('ErrorHandlerService.handleError'),
					},
				},
				{
					provide: LoadingController,
					useValue: {
						create: vi.fn().mockName('LoadingController.create'),
					},
				},
				provideTranslateServiceMock(),
				{
					provide: ActivatedRoute,
					useValue: routeStub,
				},
			],
		});
		component = TestBed.inject(HomePage);
		routeStub.snapshot.queryParamMap = convertToParamMap({});
		queryParamMap$.next(convertToParamMap({}));
	});

	it('accepts only supported account entry modes from the route', () => {
		fc.assert(
			fc.property(
				fc.oneof(fc.constantFrom('sign-in', 'reset'), fc.string()),
				(mode) => {
					queryParamMap$.next(convertToParamMap({ mode }));
					expect(component.mode()).toBe(
						['sign-in', 'reset'].includes(mode) ? mode : 'choose',
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 16,
				examples: [['sign-in'], ['reset'], ['']],
			},
		);
	});

	it('does not create a sign-in request for an invalid form', async (): Promise<void> => {
		const loadingController = TestBed.inject(
			LoadingController,
		) as unknown as Mocked<LoadingController>;

		await component.onSignIn();

		expect(loadingController.create).not.toHaveBeenCalled();
	});

	it('starts one sign-in and navigation for overlapping valid submissions', async () => {
		const login = vi.spyOn(TestBed.inject(AuthService), 'login').mockResolvedValue({} as never);
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
		vi.mocked(TestBed.inject(LoadingController).create, { partial: true }).mockResolvedValue({
			present: vi.fn().mockResolvedValue(undefined), dismiss: vi.fn().mockResolvedValue(true),
		});
		component.signInForm.setValue({ emailAddress: 'parent@example.com', password: crypto.randomUUID().slice(0, 12) });
		await Promise.all([component.onSignIn(), component.onSignIn()]);
		expect(login).toHaveBeenCalledOnce();
		expect(navigate).toHaveBeenCalledOnce();
	});

	it('does not confirm a password reset for a different address typed while the request was pending', async () => {
		const reset = vi.spyOn(TestBed.inject(AuthService), 'resetPassword').mockResolvedValue(undefined);
		component.reset.email.setValue('first@example.com');
		const request = component.reset.submit();
		component.reset.email.setValue('second@example.com');
		await request;
		expect(reset).toHaveBeenCalledExactlyOnceWith('first@example.com');
		expect(component.reset.accepted()).toBe(false);
	});

	it('signs in and returns to a permitted requested URL', async (): Promise<void> => {
		const authService = TestBed.inject(AuthService);
		const router = TestBed.inject(Router);
		const loader = {
			present: vi.fn().mockResolvedValue(undefined),
			dismiss: vi.fn().mockResolvedValue(undefined),
		};
		const loadingController = TestBed.inject(
			LoadingController,
		) as unknown as Mocked<LoadingController>;
		vi.spyOn(authService, 'login').mockResolvedValue({} as never);
		const navigateByUrl = vi
			.spyOn(router, 'navigateByUrl')
			.mockResolvedValue(true);
		loadingController.create.mockResolvedValue(loader as never);
		routeStub.snapshot.queryParamMap = convertToParamMap({
			returnUrl: '/pre-registration/profile',
		});
		component.signInForm.setValue({
			emailAddress: 'parent@example.com',
			password: 'secret123',
		});

		await component.onSignIn();

		expect(authService.login).toHaveBeenCalledWith({
			emailAddress: 'parent@example.com',
			password: 'secret123',
		});
		expect(navigateByUrl).toHaveBeenCalledWith('/pre-registration/profile');
		expect(loader.dismiss).toHaveBeenCalledOnce();
	});

	it('reports generic sign-in and reset-password failures while always dismissing the loader', async (): Promise<void> => {
		const authService = TestBed.inject(AuthService);
		const errorHandler = TestBed.inject(
			ErrorHandlerService,
		) as unknown as Mocked<ErrorHandlerService>;
		const loader = {
			present: vi.fn().mockResolvedValue(undefined),
			dismiss: vi.fn().mockRejectedValue(new Error('already dismissed')),
		};
		const loadingController = TestBed.inject(
			LoadingController,
		) as unknown as Mocked<LoadingController>;
		loadingController.create.mockResolvedValue(loader as never);
		vi.spyOn(authService, 'login').mockRejectedValue(
			new Error('sign-in failed'),
		);
		vi.spyOn(authService, 'resetPassword').mockRejectedValue(
			new Error('reset failed'),
		);
		component.signInForm.setValue({
			emailAddress: 'parent@example.com',
			password: 'secret123',
		});
		component.reset.email.setValue('parent@example.com');

		const outcomes = vi.spyOn(
			TestBed.inject(AnalyticsWrapper),
			'logEventWithParams',
		);
		await component.onSignIn();
		await component.reset.submit();
		expect(outcomes).toHaveBeenCalledWith('workflow_action', {
			operation: 'sign_in',
			outcome: 'failed',
			error_code: 'unknown',
		});
		expect(outcomes).toHaveBeenCalledWith('workflow_action', {
			operation: 'password_reset_request',
			outcome: 'failed',
			error_code: 'unknown',
		});

		expect(component.reset.pending()).toBe(false);
		expect(component.reset.accepted()).toBe(false);
		expect(errorHandler.handleError).toHaveBeenCalledTimes(2);
		expect(errorHandler.handleError).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({
				code: 'auth/sign-in-failed',
				message: 'Authentication failed',
			}),
			'translated',
		);
		expect(errorHandler.handleError).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({
				code: 'auth/password-reset-failed',
				message: 'Password reset failed',
			}),
			'translated',
		);
		expect(loader.dismiss).toHaveBeenCalledOnce();
	});

	it('shows password reset progress, skips duplicate requests, and confirms success', async (): Promise<void> => {
		const authService = TestBed.inject(AuthService);
		let resolveRequest!: () => void;
		const request = new Promise<void>((resolve) => {
			resolveRequest = resolve;
		});
		const reset = vi
			.spyOn(authService, 'resetPassword')
			.mockReturnValue(request);
		queryParamMap$.next(convertToParamMap({ mode: 'reset' }));
		component.reset.email.setValue('parent@example.com');
		const outcomes = vi.spyOn(
			TestBed.inject(AnalyticsWrapper),
			'logEventWithParams',
		);

		const firstRequest = component.reset.submit();
		await component.reset.submit();
		expect(component.reset.pending()).toBe(true);
		expect(reset).toHaveBeenCalledOnce();
		expect(component.reset.accepted()).toBe(false);

		resolveRequest();
		await firstRequest;
		expect(component.reset.pending()).toBe(false);
		expect(outcomes).toHaveBeenCalledWith('workflow_action', {
			operation: 'password_reset_request',
			outcome: 'succeeded',
		});

		expect(component.reset.accepted()).toBe(true);
		await component.reset.submit();
		expect(reset).toHaveBeenCalledOnce();
		component.reset.clear();
		expect(component.reset.email.value).toBe('');
		expect(component.reset.accepted()).toBe(false);
	});
});
