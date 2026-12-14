import * as fc from 'fast-check';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { deferred } from '../../../../../test-helpers/vitest';
import { config } from '../../../config';
import { SignInPage } from './sign-in.page';
import { provideRouter, Router } from '@angular/router';
import { AlertController } from '@ionic/angular/standalone';
import { AuthService } from '@santashop/core/admin';
class StaffSignInPage extends SignInPage {
	public readonly credentials = this.form;
}

describe('SignInPage', () => {
	let component: StaffSignInPage;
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
				{
					provide: AuthService,
					useValue: { login, getCurrentUserToken },
				},
				{ provide: AlertController, useValue: { create: createAlert } },
				provideRouter([]),
			],
		});
		component = TestBed.runInInjectionContext(() => new StaffSignInPage());
	});

	it('identifies the configured staff environment and release', () => {
		expect(component.environmentName).toBe(
			`${config.name}_${config.label}`,
		);
		expect(component.environmentVersion).toBe(config.version);
	});
	it('does not start authentication with incomplete credentials', async () => {
		await component.login();
		component.credentials.setValue({
			...credentials,
			emailAddress: 'invalid',
		});
		await component.login();
		expect(login).not.toHaveBeenCalled();
	});

	it('admits only owners and staff even when token claims are malformed', async () => {
		login.mockResolvedValue(undefined);
		component.credentials.setValue(credentials);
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
				await component.login();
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
		component.credentials.setValue(credentials);
		const navigate = vi
			.spyOn(TestBed.inject(Router), 'navigate')
			.mockResolvedValue(true);

		const firstLogin = component.login();
		await component.login();

		expect(login).toHaveBeenCalledOnce();

		pending.resolve();
		await firstLogin;

		expect(navigate).toHaveBeenCalledWith(['/admin']);
	});

	it('uses a structured network failure without displaying provider details', async () => {
		login.mockRejectedValue({ code: 'auth/network-request-failed', message: 'Private diagnostics' });
		component.credentials.setValue(credentials);
		await component.login();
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
		component.credentials.setValue(credentials);

		await component.login();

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
