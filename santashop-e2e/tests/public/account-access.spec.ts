import {
	test,
	expect,
	type E2eRegistrationBoundary,
} from '../../fixtures/test-fixtures';
import {
	createAccountViaUi,
	fillCreateAccountForm,
	randomAccount,
	selectReferralViaUi,
	signInViaUi,
	signOutViaUi,
} from '../../fixtures/account-helpers';
import {
	E2E_AUTH_EMULATOR_URL,
	E2E_FIRESTORE_EMULATOR_URL,
	E2E_PROJECT_ID,
} from '../../fixtures/season';

const readPasswordResetLink = async (
	request: import('@playwright/test').APIRequestContext,
	emailAddress: string,
): Promise<string> => {
	const response = await request.get(
		`${E2E_AUTH_EMULATOR_URL}/emulator/v1/projects/${encodeURIComponent(E2E_PROJECT_ID)}/oobCodes`,
	);
	if (!response.ok()) return '';

	const payload = (await response.json()) as {
		oobCodes?: {
			email?: string;
			requestType?: string;
			oobLink?: string;
		}[];
	};
	const matchingCodes = payload.oobCodes ?? [];
	for (let index = matchingCodes.length - 1; index >= 0; index -= 1) {
		const code = matchingCodes[index];
		if (
			code?.email === emailAddress &&
			code.requestType === 'PASSWORD_RESET' &&
			code.oobLink
		) {
			return code.oobLink;
		}
	}

	return '';
};

test.describe('customer account and session access', () => {
	test.beforeEach(async ({ clearData, seedScenario }) => {
		await clearData();
		await seedScenario('create-account-enabled');
	});

	test('AUTH-022 resumes interrupted account setup after normal UI sign-in', async ({
		page,
		seedAdminUser,
		inspectRegistrationBoundary,
	}) => {
		const account = randomAccount();
		await seedAdminUser({
			emailAddress: account.emailAddress,
			password: account.password,
			roles: [],
			incompleteSignup: true,
		});
		await signInViaUi(page, account);
		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
		await expect(page.locator('#children-heading')).toBeVisible();
		await expect
			.poll(async () => {
				const state = await inspectRegistrationBoundary(
					account.emailAddress,
				);
				return [
					state.authUserCount,
					state.userDocumentCount,
					state.registrationCount,
					state.ownedQrObjectCount,
				];
			})
			.toEqual([1, 1, 1, 1]);
		const before = await inspectRegistrationBoundary(account.emailAddress);
		await page.reload();
		await expect(page.locator('#children-heading')).toBeVisible();
		expect(
			(await inspectRegistrationBoundary(account.emailAddress)).qrPaths,
		).toEqual(before.qrPaths);
	});

	test('AUTH-001 creates an account and enters authenticated registration', async ({
		page,
	}) => {
		const account = randomAccount();
		account.zipCode = '01234';
		await createAccountViaUi(page, account);

		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
		await expect(page.locator('#menuButton')).toBeVisible();
		await expect(page.locator('#children-heading')).toBeVisible();
		await page.goto('/pre-registration/profile');
		await expect(
			page.locator('input[formControlName="zipCode"]'),
		).toHaveValue('01234');
	});

	test('AUTH-023 saves contact and credential changes from the keyboard and signs in again', async ({ page }) => {
		const account = randomAccount();
		const next = randomAccount();
		await createAccountViaUi(page, account);
		await page.goto('/pre-registration/profile');
		const contact = page.getByRole('form', { name: /Change Name/ });
		const zip = contact.getByRole('textbox', { name: /zip code/i, disabled: false });
		await contact.getByRole('textbox', { name: /first name/i }).fill('Robin');
		await zip.fill('01234');
		await expect(contact.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
		await zip.press('Enter');
		await expect(page.getByText('Robin User · 01234')).toBeVisible({ timeout: 15000 });

		await page.getByText('Change Email', { exact: true }).click();
		const email = page.getByRole('form', { name: 'Change Email' });
		await email.getByRole('textbox', { name: 'New Email' }).fill(next.emailAddress);
		const confirm = email.getByLabel('Password', { exact: true }).and(page.locator('input:enabled'));
		await confirm.fill(account.password);
		await expect(email.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
		await confirm.press('Enter');
		await expect(page.getByText('Your email address was updated')).toBeVisible({ timeout: 15000 });
		await page.getByRole('button', { name: /^ok$/i }).click();
		await expect(page.getByText(next.emailAddress, { exact: true })).toBeVisible();

		await page.getByText('Change Password', { exact: true }).click();
		const credentials = page.getByRole('form', { name: 'Change Password' });
		await credentials.getByLabel('Current Password', { exact: true }).fill(account.password);
		const password = credentials.getByLabel('New Password', { exact: true }).and(page.locator('input:enabled'));
		await password.fill(next.password);
		await expect(credentials.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
		await password.press('Enter');
		await expect(page.getByText('Password Changed', { exact: true })).toBeVisible({ timeout: 15000 });
		await page.getByRole('button', { name: /^ok$/i }).click();

		await signOutViaUi(page);
		await signInViaUi(page, next);
		await page.goto('/pre-registration/profile');
		await expect(zip).toHaveValue('01234');
		await expect(page.getByText('Robin User · 01234')).toBeVisible();
		await expect(page.getByText(next.emailAddress, { exact: true })).toBeVisible();
	});

	test('AUTH-002 requires valid fields and policy acceptance', async ({
		page,
	}) => {
		const account = randomAccount();
		await page.goto('/sign-up');
		const submitButton = page.locator('#submitButton');
		await expect(submitButton).toBeDisabled();

		await page.fill('#firstName', account.firstName);
		await page.fill('#lastName', account.lastName);
		await page.fill('#zipCode', account.zipCode);
		await page.fill('#emailAddress', account.emailAddress);
		await page.fill('#password', account.password);
		const passwordInput = page.locator(
			'#password',
		);
		await expect(passwordInput).toHaveAttribute('type', 'password');
		await page
			.getByRole('button', { name: 'Show password', exact: true })
			.click();
		await expect(passwordInput).toHaveAttribute('type', 'text');
		await expect(passwordInput).toHaveValue(account.password);
		await page
			.getByRole('button', { name: 'Hide password', exact: true })
			.click();
		await expect(passwordInput).toHaveAttribute('type', 'password');
		await expect(page.locator('#password2')).toHaveCount(0);
		await expect(submitButton).toBeDisabled();

		const policyCheckbox = page.locator('#legalCheckbox');
		await policyCheckbox.click();
		await expect(policyCheckbox).toBeChecked();
		await expect(submitButton).toBeDisabled();

		await selectReferralViaUi(page);
		await expect(submitButton).toBeEnabled({
			timeout: 15000,
		});
	});

	test('AUTH-010 accepts a long email through signup and later sign-in', async ({
		page,
	}) => {
		const account = randomAccount();
		account.emailAddress = account.emailAddress.replace(
			'@',
			'+long-email-validation-journey@',
		);
		expect(account.emailAddress.length).toBeGreaterThan(40);
		await createAccountViaUi(page, account);
		await signOutViaUi(page);
		await signInViaUi(page, account);
		await expect(page.locator('#children-heading')).toBeVisible();
	});

	test('AUTH-011 updates visible email errors as the value changes', async ({
		page,
	}) => {
		await page.goto('/sign-up');
		const input = page.locator('#emailAddress');
		const emailField = page.locator('shop-field').filter({ has: input });
		await input.focus();
		await input.blur();
		await expect(
			emailField.getByText('This field is required'),
		).toBeVisible();

		await input.fill(`${'a'.repeat(242)}@example.test`);
		await input.blur();
		await expect(emailField.getByText(/Maximum length is/)).toBeVisible();

		await input.fill('not-an-email');
		await input.blur();
		await expect(
			emailField.getByText('Must be a valid email address'),
		).toBeVisible();
		await expect(
			emailField.getByText('This field is required'),
		).toBeHidden();

		await input.fill('valid-email@example.test');
		await input.blur();
		await expect(input).not.toHaveAttribute('aria-invalid', 'true');
		await expect(input).toHaveAccessibleDescription('');
		await expect(
			emailField.getByText('Must be a valid email address'),
		).toBeHidden();
	});

	test('AUTH-003 shows a recovery message for a duplicate account', async ({
		page,
	}) => {
		const existingAccount = randomAccount();
		await createAccountViaUi(page, existingAccount);
		await signOutViaUi(page);

		await page.goto('/sign-up');
		await fillCreateAccountForm(page, {
			...randomAccount(),
			emailAddress: existingAccount.emailAddress,
		});
		await page.click('#legalCheckbox');
		await selectReferralViaUi(page);
		await expect(page.locator('#submitButton')).toBeEnabled({ timeout: 15000 });
		await page.click('#submitButton');
		await page.click('shop-alert button[data-role="confirm"]');

		const alert = page.locator('shop-alert > dialog[open]');
		await expect(alert).toContainText(/account/i, { timeout: 10000 });
		await expect(alert).toContainText(existingAccount.emailAddress);
	});

	test('AUTH-004 and AUTH-005 preserve return access and protect private routes', async ({
		page,
	}) => {
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await signOutViaUi(page);

		await page.goto('/pre-registration/overview');
		await expect(page).toHaveURL(/\/\?mode=sign-in/);
		await signInViaUi(page, account);
		await expect(page.locator('#children-heading')).toBeVisible({
			timeout: 15000,
		});
	});

	test('AUTH-006 redirects an authenticated user away from redundant entry routes', async ({
		page,
	}) => {
		const account = randomAccount();
		await createAccountViaUi(page, account);

		await page.goto('/sign-in');
		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
		await page.goto('/sign-up');
		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
	});

	test('AUTH-007 accepts a password recovery request through the Auth emulator', async ({
		page,
	}) => {
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await signOutViaUi(page);

		await page.goto('/?mode=reset');
		await page.fill('#resetPasswordEmail', account.emailAddress);
		const resetButton = page.locator('#resetPasswordButton');
		await expect(resetButton).toBeEnabled({
			timeout: 15000,
		});
		await page.locator('#resetPasswordEmail').press('Enter');
		await expect(
			page.getByText('Password reset request received', { exact: true }),
		).toBeVisible({
			timeout: 15000,
		});
	});

	test('AUTH-012 completes password recovery with the Auth emulator OOB link', async ({
		page,
		request,
	}) => {
		const account = randomAccount();
		const replacementPassword = `${account.password}Reset`;
		await createAccountViaUi(page, account);
		await signOutViaUi(page);

		await page.goto('/?mode=reset');
		await page.fill('#resetPasswordEmail', account.emailAddress);
		await page.locator('#resetPasswordButton').click();
		await expect(
			page.getByText('Password reset request received', { exact: true }),
		).toBeVisible({ timeout: 15000 });

		let resetLink = '';
		await expect
			.poll(
				async () => {
					resetLink = await readPasswordResetLink(
						request,
						account.emailAddress,
					);
					return resetLink;
				},
				{ timeout: 15000 },
			)
			.toBeTruthy();
		if (!resetLink)
			throw new Error('Auth emulator reset link was not created.');

		const resetResponse = await request.get(
			`${resetLink}&newPassword=${encodeURIComponent(replacementPassword)}`,
		);
		if (!resetResponse.ok()) {
			throw new Error(
				`Auth emulator password reset failed (${resetResponse.status()}): ${await resetResponse.text()}`,
			);
		}

		await page.goto('/?mode=sign-in');
		await page.fill('#signInEmail', account.emailAddress);
		await page.fill('#signInPassword', account.password);
		await page.locator('#signInButton').click();
		const rejectedAlert = page.locator('shop-alert > dialog[open]');
		await expect(rejectedAlert).toBeVisible({ timeout: 10000 });
		await expect(rejectedAlert).toContainText(
			/credential|password|account|authentication/i,
		);
		await rejectedAlert.getByRole('button').first().click();

		await signInViaUi(page, {
			emailAddress: account.emailAddress,
			password: replacementPassword,
		});
		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
	});

	test('AUTH-008 shows a recovery message for invalid credentials', async ({
		page,
	}) => {
		await page.goto('/?mode=sign-in');
		await page.fill('#signInEmail', 'missing@example.com');
		await page.fill('#signInPassword', 'WrongPassword123!');
		await page.locator('#signInPassword').press('Enter');

		const alert = page.locator('shop-alert > dialog[open]');
		await expect(alert).toBeVisible({ timeout: 10000 });
		await expect(alert).toContainText(
			/credential|password|account|user-not-found/i,
		);
	});

	test('AUTH-009 opens and dismisses both required legal documents', async ({
		page,
	}) => {
		await page.goto('/sign-up');

		await page
			.getByText('Terms and Conditions', { exact: true })
			.first()
			.click();
		const termsModal = page.locator('shop-modal:not(.popover) > dialog[open]').filter({
			has: page.locator('app-terms-of-service-modal'),
		});
		await expect(termsModal).toBeVisible();
		await expect(
			termsModal.locator('.shop-header #closeTermsOfServiceButton'),
		).toBeVisible();
		await expect(termsModal.locator('.shop-footer')).toHaveCount(0);
		await termsModal
			.getByRole('button', { name: 'Close', exact: true })
			.click();
		await expect(termsModal).toBeHidden();

		await page.getByText('Privacy Policy', { exact: true }).first().click();
		const privacyModal = page.locator('shop-modal:not(.popover) > dialog[open]').filter({
			has: page.locator('app-privacy-policy-modal'),
		});
		await expect(privacyModal).toBeVisible();
		await expect(
			privacyModal.locator('.shop-header #closePrivacyPolicyButton'),
		).toBeVisible();
		await expect(privacyModal.locator('.shop-footer')).toHaveCount(0);
		await privacyModal
			.getByRole('button', { name: 'Close', exact: true })
			.click();
		await expect(privacyModal).toBeHidden();
	});

	test('AUTH-014 signs in with a whitespace password and observes cross-tab sign-out without reloading', async ({
		page,
		context,
	}) => {
		const account = { ...randomAccount(), password: ' winter-pass-2026 ' };
		await createAccountViaUi(page, account);
		await expect(page.locator('#children-heading')).toBeVisible();
		const timeOrigin = await page.evaluate(() => performance.timeOrigin);
		const otherTab = await context.newPage();
		await otherTab.goto('/pre-registration/overview');
		await expect(otherTab.locator('#children-heading')).toBeVisible();
		await page.locator('#menuButton').click();
		await expect(page.getByRole('dialog').locator('#signOutButton')).toBeVisible();
		await signOutViaUi(otherTab);
		await expect(page).toHaveURL(/\/$/);
		await expect(page.locator('#children-heading')).not.toBeVisible();
		expect(await page.evaluate(() => performance.timeOrigin)).toBe(
			timeOrigin,
		);
		await expect(page.getByRole('alertdialog')).toHaveCount(0);
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await otherTab.close();
		await signInViaUi(page, account);
		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
	});
	for (const fault of [
		'lost-creation-response',
		'transient-sign-in-failure',
	] as const) {
		test(`AUTH-016 recovers ${fault} without duplicating the committed account`, async ({
			page,
			inspectRegistrationBoundary,
		}) => {
			const account = {
				...randomAccount(),
				password: ' winter-pass-2026 ',
			};
			let committed: E2eRegistrationBoundary | undefined;
			await page.route(
				'**/newAccount',
				async (route) => {
					const response = await route.fetch();
					expect(response.ok()).toBe(true);
					committed = await inspectRegistrationBoundary(
						account.emailAddress,
					);
					expect((await response.json()).result).toBe(committed.uid);
					expect(committed).toMatchObject({
						authUserCount: 1,
						userDocumentCount: 1,
						registrationCount: 1,
						ownedQrObjectCount: 1,
					});
					if (fault === 'lost-creation-response')
						await route.abort('connectionreset');
					else await route.fulfill({ response });
				},
				{ times: 1 },
			);
			if (fault === 'transient-sign-in-failure') {
				await page.route(
					'**/accounts:signInWithPassword*',
					async (route) => {
						expect(committed).toBeDefined();
						await route.abort('connectionreset');
					},
					{ times: 1 },
				);
			}
			await page.goto('/sign-up');
			await fillCreateAccountForm(page, account);
			await page.click('#legalCheckbox');
			await selectReferralViaUi(page);
			await page.locator('#submitButton').click();
			await page
				.locator('shop-alert button[data-role="confirm"]')
				.click();
			const alert = page.locator('shop-alert > dialog[open]');
			await expect(alert).toContainText(
				fault === 'lost-creation-response'
					? 'Error Encountered'
					: 'Account created',
				{ timeout: 15000 },
			);
			expect(committed).toBeDefined();
			if (!committed)
				throw new Error(
					'Account creation did not commit before recovery.',
				);
			await expect(page.locator('#emailAddress')).toHaveValue(
				account.emailAddress,
			);
			await expect(page.locator('#password')).toHaveValue(
				account.password,
			);
			if (fault === 'lost-creation-response') {
				await alert
					.getByRole('button', { name: 'Ok', exact: true })
					.click();
				await page.locator('#submitButton').click();
				await page
					.locator('shop-alert button[data-role="confirm"]')
					.click();
				await expect(alert).toContainText('Account in use', {
					timeout: 15000,
				});
			}
			await expect(
				alert.getByRole('button', {
					name: 'Reset password',
					exact: true,
				}),
			).toBeVisible();
			await alert
				.getByRole('button', { name: 'Sign In', exact: true })
				.click();
			await expect(page).toHaveURL(/\/?\?mode=sign-in$/);
			await page.locator('#signInEmail').fill(account.emailAddress);
			await page.locator('#signInPassword').fill(account.password);
			await page.locator('#signInButton').click();
			await expect(page).toHaveURL(/\/pre-registration\/overview$/, {
				timeout: 15000,
			});
			await expect(page.locator('#children-heading')).toBeVisible();
			const recovered = await inspectRegistrationBoundary(
				account.emailAddress,
			);
			expect(recovered).toMatchObject({
				authUserCount: 1,
				userDocumentCount: 1,
				registrationCount: 1,
				ownedQrObjectCount: 1,
			});
			expect(recovered.uid).toBe(committed.uid);
			expect(recovered.qrPaths).toEqual(committed.qrPaths);
			expect(recovered.registration).toEqual(committed.registration);
		});
	}

	test('AUTH-015 shows Spanish signup phases and a readable recovery alert on mobile', async ({
		page,
		request,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.addInitScript(() =>
			localStorage.setItem('santashop-language', 'es'),
		);
		let createDone!: () => void;
		let signInDone!: () => void;
		const createGate = new Promise<void>((resolve) => {
			createDone = resolve;
		});
		const signInGate = new Promise<void>((resolve) => {
			signInDone = resolve;
		});
		await page.route('**/newAccount', async (route) => {
			await createGate;
			await route.continue();
		});
		await page.route('**/accounts:signInWithPassword*', async (route) => {
			await signInGate;
			await route.continue();
		});
		const account = { ...randomAccount(), password: ' winter-pass-2026 ' };
		await page.goto('/sign-up');
		await fillCreateAccountForm(page, account);
		await selectReferralViaUi(page);
		await page.locator('#legalCheckbox').click();
		await expect(page.locator('#submitButton')).toBeEnabled({ timeout: 15000 });
		await page.locator('#submitButton').click();
		await page
			.locator('shop-alert button[data-role="confirm"]')
			.click();
		// The request gates keep each phase visible after form submission.
		await expect(page.locator('shop-loading > dialog[open]')).toContainText(
			'Creando tu cuenta...',
		);
		createDone();
		await expect(page.locator('shop-loading > dialog[open]')).toContainText(
			'Iniciando sesión',
		);
		signInDone();
		await expect(page).toHaveURL(/\/pre-registration\/overview$/, {
			timeout: 30000,
		});
		await expect(page.locator('#children-heading')).toBeVisible();
		await expect(page.locator('shop-loading > dialog[open]')).toHaveCount(0);
		const login = await request.post(
			E2E_AUTH_EMULATOR_URL +
				'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator-test-key',
			{
				data: {
					email: account.emailAddress,
					password: account.password,
					returnSecureToken: true,
				},
			},
		);
		expect(login.ok()).toBeTruthy();
		const { localId } = (await login.json()) as { localId: string };
		const deletion = await request.delete(
			E2E_FIRESTORE_EMULATOR_URL +
				'/v1/projects/' +
				E2E_PROJECT_ID +
				'/databases/(default)/documents/registrations/' +
				encodeURIComponent(localId),
			{ headers: { Authorization: 'Bearer owner' } },
		);
		expect(deletion.ok()).toBeTruthy();
		await page.reload();
		const alert = page.locator('shop-alert > dialog[open]');
		await expect(alert).toContainText('No se puede acceder al registro');
		await expect(alert).toContainText(
			'Actualiza esta página para reintentar.',
		);
		const acknowledge = alert.getByRole('button', {
			name: 'Aceptar',
			exact: true,
		});
		await expect(acknowledge).toBeVisible();
		const bounds = await acknowledge.boundingBox();
		expect(bounds).not.toBeNull();
		if (!bounds)
			throw new Error('Recovery acknowledgement has no visible bounds.');
		expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
		await acknowledge.click();
		await expect(alert).toHaveCount(0);
	});
});
