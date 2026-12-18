import { SignInPage } from './sign-in.page';
import { config } from '../../../config';
import { AlertController } from '@santashop/core/ui';
import * as fc from 'fast-check';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { deferred } from '../../../../../test-helpers/vitest';
import { StaffSignIn } from './staff-sign-in';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '@santashop/core/admin';

describe('StaffSignIn', () => {
	let account: StaffSignIn;
	const credentials = {
		emailAddress: 'staff@example.test',
		password: 'secret',
	};
	const login = vi.fn();
	const getCurrentUserToken = vi.fn();
	const alert = { present: vi.fn().mockResolvedValue(undefined) };
	const createAlert = vi.fn().mockResolvedValue(alert);

	beforeEach(() => {
		login.mockReset();
		getCurrentUserToken.mockReset();
		getCurrentUserToken.mockResolvedValue({ claims: { roles: ['admin'] } });
		alert.present.mockClear();
		createAlert.mockClear();
		TestBed.configureTestingModule({
			providers: [
				StaffSignIn, SignInPage,
				{
					provide: AuthService,
					useValue: { login, getCurrentUserToken },
				},
				{ provide: AlertController, useValue: { create: createAlert } },
				provideRouter([]),
			],
		});
		account = TestBed.inject(StaffSignIn);
	});

	it('identifies the configured staff environment and release', () => {
		const release = TestBed.inject(SignInPage);
		expect(release.environmentName).toBe(config.name + '_' + config.label);
		expect(release.environmentVersion).toBe(config.version);
	});

	it('does not start authentication with incomplete credentials', async () => {
		await account.login();
		account.form.setValue({
			...credentials,
			emailAddress: 'invalid',
		});
		await account.login();
		expect(login).not.toHaveBeenCalled();
	});

	it('admits only owners and staff even when token claims are malformed', async () => {
		login.mockResolvedValue(undefined);
		account.form.setValue(credentials);
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);
		const valid = fc.record({
			owner: fc.boolean(),
			roles: fc.subarray(['stats', 'admin', 'checkin']),
		});
		const claims = fc.oneof(
			valid,
			fc.constantFrom({}, null, [], { roles: 'admin' }),
		);
		await fc.assert(
			fc.asyncProperty(claims, async (value) => {
				vi.clearAllMocks();
				getCurrentUserToken.mockResolvedValue({ claims: value });
				await account.login();
				expect(login).toHaveBeenCalledExactlyOnceWith(credentials);
				const allowed =
					value &&
					'owner' in value &&
					(value.owner ||
						value.roles.includes('admin') ||
						value.roles.includes('checkin'));
				if (allowed) {
					expect(navigate).toHaveBeenCalledWith(['/admin']);
					expect(createAlert).not.toHaveBeenCalled();
				} else {
					expect(navigate).not.toHaveBeenCalled();
					expect(createAlert).toHaveBeenCalledWith({
						header: 'Access Denied',
						message:
							'Your account is signed in, but it does not have staff access. Contact an administrator if you need access.',
						buttons: ['Ok'],
					});
					expect(alert.present).toHaveBeenCalledOnce();
				}
			}),
			{
				seed: 20261213,
				numRuns: 40,
				examples: [
					[null],
					[{}],
					[[]],
					[{ roles: 'admin' }],
					[{ owner: true, roles: [] }],
				],
			},
		);
	});
	it('does not submit again while a sign-in request is pending', async () => {
		const pending = deferred();
		login.mockReturnValue(pending.promise);
		account.form.setValue(credentials);
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);

		const firstLogin = account.login();
		await account.login();

		expect(login).toHaveBeenCalledOnce();

		pending.resolve();
		await firstLogin;

		expect(navigate).toHaveBeenCalledWith(['/admin']);
	});

	it('uses a structured network failure without displaying provider details', async () => {
		login.mockRejectedValue({ code: 'auth/network-request-failed', message: 'Private diagnostics' });
		account.form.setValue(credentials);
		await account.login();
		expect(createAlert).toHaveBeenCalledWith(expect.objectContaining({
			message: 'Check your internet connection and try again.',
		}));
	});

	it.each([
		['auth/wrong-password', 'Wrong Password'],
		['auth/user-not-found', 'Wrong Email Address'],
		['auth/too-many-requests', 'Account locked out'],
		['other', 'Unknown Error'],
	])('explains %s login errors as %s', async (code, header) => {
		login.mockRejectedValue(new Error(`Firebase: ${code}`));
		account.form.setValue(credentials);

		await account.login();

		expect(createAlert).toHaveBeenCalledWith({
			header,
			message:
				code === 'auth/too-many-requests'
					? 'Too many sign-in attempts. Wait a few minutes and try again.'
					: 'Unable to sign in. Please check your email and password and try again.',
			buttons: ['Ok'],
		});
		expect(alert.present).toHaveBeenCalledOnce();
	});
});
