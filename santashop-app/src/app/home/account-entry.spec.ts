import { signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { LoadingController } from '@santashop/core/ui';
import * as fc from 'fast-check';

import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';

import { AccountEntry } from './account-entry';
import { AnalyticsWrapper, AppStateService, AuthService, ErrorHandlerService } from '@santashop/core/customer';
import { BehaviorSubject } from 'rxjs';

describe('AccountEntry', () => {
	let entry: AccountEntry;

	const queryParamMap$ = new BehaviorSubject(convertToParamMap({}));
	const routeStub = {
		snapshot: { queryParamMap: convertToParamMap({}) },
		queryParamMap: queryParamMap$,
	};

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				AccountEntry,
				{ provide: AppStateService, useValue: { createAccountEnabled: signal(true) } },
				{ provide: AuthService, useValue: { login: vi.fn(), resetPassword: vi.fn() } },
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
				{ provide: TranslateService, useValue: { instant: vi.fn().mockReturnValue('translated') } },
				{
					provide: ActivatedRoute,
					useValue: routeStub,
				},
			],
		});
		entry = TestBed.inject(AccountEntry);
		routeStub.snapshot.queryParamMap = convertToParamMap({});
		queryParamMap$.next(convertToParamMap({}));
	});

	it('accepts only supported account entry modes from the route', () => {
		fc.assert(
			fc.property(
				fc.oneof(fc.constantFrom('sign-in', 'reset'), fc.string()),
				(mode) => {
					queryParamMap$.next(convertToParamMap({ mode }));
					expect(entry.mode()).toBe(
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

		await entry.onSignIn();

		expect(loadingController.create).not.toHaveBeenCalled();
	});

	it('starts one sign-in and navigation for overlapping valid submissions', async () => {
		const login = vi.spyOn(TestBed.inject(AuthService), 'login').mockResolvedValue({} as never);
		const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
		vi.mocked(TestBed.inject(LoadingController).create, { partial: true }).mockResolvedValue({
			present: vi.fn().mockResolvedValue(undefined), dismiss: vi.fn().mockResolvedValue(true),
		});
		entry.signInForm.setValue({ emailAddress: 'parent@example.com', password: crypto.randomUUID().slice(0, 12) });
		await Promise.all([entry.onSignIn(), entry.onSignIn()]);
		expect(login).toHaveBeenCalledOnce();
		expect(navigate).toHaveBeenCalledOnce();
	});

	it('does not confirm a password reset for a different address typed while the request was pending', async () => {
		const reset = vi.spyOn(TestBed.inject(AuthService), 'resetPassword').mockResolvedValue(undefined);
		entry.reset.email.setValue('first@example.com');
		const request = entry.reset.submit();
		entry.reset.email.setValue('second@example.com');
		await request;
		expect(reset).toHaveBeenCalledExactlyOnceWith('first@example.com');
		expect(entry.reset.accepted()).toBe(false);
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
		entry.signInForm.setValue({
			emailAddress: 'parent@example.com',
			password: 'secret123',
		});

		await entry.onSignIn();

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
		entry.signInForm.setValue({
			emailAddress: 'parent@example.com',
			password: 'secret123',
		});
		entry.reset.email.setValue('parent@example.com');

		const outcomes = vi.spyOn(
			TestBed.inject(AnalyticsWrapper),
			'logEventWithParams',
		);
		await entry.onSignIn();
		await entry.reset.submit();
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

		expect(entry.reset.pending()).toBe(false);
		expect(entry.reset.accepted()).toBe(false);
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
		entry.reset.email.setValue('parent@example.com');
		const outcomes = vi.spyOn(
			TestBed.inject(AnalyticsWrapper),
			'logEventWithParams',
		);

		const firstRequest = entry.reset.submit();
		await entry.reset.submit();
		expect(entry.reset.pending()).toBe(true);
		expect(reset).toHaveBeenCalledOnce();
		expect(entry.reset.accepted()).toBe(false);

		resolveRequest();
		await firstRequest;
		expect(entry.reset.pending()).toBe(false);
		expect(outcomes).toHaveBeenCalledWith('workflow_action', {
			operation: 'password_reset_request',
			outcome: 'succeeded',
		});

		expect(entry.reset.accepted()).toBe(true);
		await entry.reset.submit();
		expect(reset).toHaveBeenCalledOnce();
		entry.reset.clear();
		expect(entry.reset.email.value).toBe('');
		expect(entry.reset.accepted()).toBe(false);
	});
});
