import { test, expect } from '../../fixtures/test-fixtures';
import {
	defaultAdminAccount,
	fillInput,
	fillAdminSignInForm,
	signInAdminViaUi,
} from '../../fixtures/admin-helpers';
import {
	E2E_FIRESTORE_EMULATOR_URL,
	E2E_PROJECT_ID,
	E2E_PROGRAM_YEAR,
	e2eDateTime,
} from '../../fixtures/season';

const scanManualCode = async (
	page: import('@playwright/test').Page,
	code: string,
): Promise<void> => {
	await page.goto('/admin/checkin/scan');
	await page.locator('#manualCheckInCodeButton').click();
	const alert = page.locator('shop-alert > dialog[open]').last();
	await expect(alert).toBeVisible();
	await alert.locator('input').fill(code);
	await alert.getByRole('button', { name: 'OK', exact: true }).click();
};

const expectBlockedRegistration = async (
	page: import('@playwright/test').Page,
	code: string,
): Promise<void> => {
	await expect(
		page.locator('dl[aria-label="Registration details"] dd'),
	).toHaveText(['Casey Checkin', code, '1']);
};

const registration = {
	uid: 'checkin-registration-e2e',
	firstName: 'Casey',
	lastName: 'Checkin',
	emailAddress: 'casey.checkin-e2e@test.com',
	zipCode: '80202',
	code: 'E2ECHK01',
	dateTime: e2eDateTime(12, 15, 16),
};

test.describe('check-in and staff registration operations', () => {
	test.beforeEach(async ({ clearData, seedPublicParams, seedAdminUser }) => {
		await clearData();
		await seedPublicParams({});
		await seedAdminUser(defaultAdminAccount());
	});

	test('CHECKIN-010 completes a valid manual-code check-in', async ({
		page,
		seedRegistration,
	}) => {
		await seedRegistration(registration);
		await signInAdminViaUi(page, defaultAdminAccount());
		const pageErrors: string[] = [];
		page.on('pageerror', (error) => pageErrors.push(error.message));
		await page.goto('/admin/checkin/scan');
		await expect(page).toHaveURL(/\/admin\/checkin\/scan$/);
		if (pageErrors.length) throw new Error(pageErrors.join('\n'));
		await page.locator('#manualCheckInCodeButton').click();
		const alert = page.locator('shop-alert > dialog[open]').last();
		await expect(alert).toBeVisible();
		const input = alert.locator('input');
		await expect(input).toHaveAttribute(
			'placeholder',
			'Code (8 letters or numbers)',
		);
		await expect(input).toHaveAttribute('minlength', '8');
		await expect(input).toHaveAttribute('maxlength', '8');
		const resolutions: unknown[] = [];
		page.on('request', (request) => {
			if (
				request.method() === 'POST' &&
				request.url().endsWith('/resolveRegistrationScan')
			) {
				resolutions.push(request.postDataJSON());
			}
		});
		const ok = alert.getByRole('button', { name: 'OK', exact: true });
		for (const code of ['', 'XYZ', 'zzzzzzz', 'ABCD!234']) {
			await input.fill(code);
			await ok.click();
			await expect(alert).toContainText(
				'Enter 8 letters or numbers, as shown below the QR image.',
			);
			await expect(alert).toBeVisible();
			await expect(input).toHaveValue(code);
			expect(resolutions).toHaveLength(0);
		}
		await input.fill(registration.code.toLowerCase());
		await ok.click();
		await expect(page).toHaveURL(/\/admin\/checkin\/review$/);
		await expect(alert).toHaveCount(0);
		expect(resolutions).toEqual([
			expect.objectContaining({
				data: { code: registration.code, inputMethod: 'manual' },
			}),
		]);
		await expect(
			page.getByText('Casey Checkin', { exact: true }),
		).toBeVisible();
		await page.getByText('Yes, check in', { exact: true }).click();
		await expect(page).toHaveURL(/\/admin\/checkin\/confirmation$/);
		await expect(page.getByText('Give the shopper 1 coupon.')).toBeVisible();
	});

	test('CHECKIN-004 keeps an unknown manual code out of check-in and offers staff lookup recovery', async ({
		page,
	}) => {
		await signInAdminViaUi(page, defaultAdminAccount());
		await scanManualCode(page, 'MISSING1');
		const alert = page.locator('shop-alert > dialog[open]').last();
		await expect(alert).toContainText(
			'That registration could not be found',
		);
		await expect(page).not.toHaveURL(
			/\/admin\/checkin\/(review|confirmation)/,
		);
		await alert
			.getByRole('button', { name: 'Try Search', exact: true })
			.click();
		await expect(page).toHaveURL(/\/admin\/search$/);
		await expect(
			page.getByRole('heading', {
				name: 'Find a registration',
				exact: true,
			}),
		).toHaveText('Find a registration');
	});

	test('CHECKIN-INCOMPLETE-001 blocks an incomplete manual-code match and offers lookup recovery', async ({
		page,
		seedRegistration,
	}) => {
		await seedRegistration({
			...registration,
			uid: 'incomplete-checkin-e2e',
			code: 'E2EINC01',
			incomplete: true,
		});
		await signInAdminViaUi(page, defaultAdminAccount());
		await scanManualCode(page, 'E2EINC01');
		const alert = page.locator('shop-alert > dialog[open]').last();
		await expect(alert).toContainText(
			'That registration is incomplete and cannot be checked in.',
		);
		await expect(page).not.toHaveURL(
			/\/admin\/checkin\/(review|confirmation)/,
		);
		await alert
			.getByRole('button', { name: 'Try Search', exact: true })
			.click();
		await expect(page).toHaveURL(/\/admin\/search$/);
	});

	test('CHECKIN-007A blocks a likely accidental rescan immediately', async ({
		page,
		seedRegistration,
	}) => {
		await seedRegistration({
			...registration,
			uid: 'duplicate-checkin-e2e',
			code: 'E2EDUP01',
			hasCheckedIn: true,
		});
		await signInAdminViaUi(page, defaultAdminAccount());
		await scanManualCode(page, 'E2EDUP01');
		await expectBlockedRegistration(page, 'E2EDUP01');
		await expect(page).toHaveURL(
			/\/admin\/checkin\/duplicate\/duplicate-checkin-e2e$/,
		);
		await expect(
			page.getByText('Possible accidental double scan'),
		).toBeVisible();
		await expect(
			page.getByText('Do not issue tickets or coupons.'),
		).toBeVisible();
		await expect(
			page.getByRole('heading', { name: 'Current blocked attempt' }),
		).toBeVisible();
		await expect(
			page.getByRole('heading', { name: 'Original successful check-in' }),
		).toBeVisible();
		await expect(
			page.getByText('Code ending in UP01', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText(/seconds before this attempt/),
		).toBeVisible();
		await expect(
			page.getByRole('button', { name: 'Start Over', exact: true }),
		).toBeVisible();
		await expect(
			page
				.getByText(/coupons?/i)
				.filter({ hasNotText: 'Do not issue tickets or coupons.' }),
		).toHaveCount(0);
	});

	test('CHECKIN-007B adds a late duplicate to the admin scan risk review', async ({
		page,
		seedRegistration,
	}) => {
		await seedRegistration({
			...registration,
			uid: 'late-duplicate-e2e',
			code: 'E2ELATE1',
			hasCheckedIn: true,
			checkInDateTime: new Date(
				Date.now() - 2 * 24 * 60 * 60 * 1000,
			).toISOString(),
		});
		await signInAdminViaUi(page, defaultAdminAccount());
		await scanManualCode(page, 'E2ELATE1');
		await expectBlockedRegistration(page, 'E2ELATE1');
		await expect(
			page.getByText('This ticket was already used.'),
		).toBeVisible();
		await expect(
			page.getByText('Contact a DSCS member to resolve this attempt.'),
		).toBeVisible();
		await expect(
			page.getByRole('heading', { name: 'Current blocked attempt' }),
		).toBeVisible();
		await expect(
			page.getByRole('heading', { name: 'Original successful check-in' }),
		).toBeVisible();
		await expect(
			page.getByText('Code ending in ATE1', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText(/seconds before this attempt/),
		).toBeVisible();
		await expect(
			page.getByRole('button', { name: 'Start Over', exact: true }),
		).toBeVisible();
		await page.goto('/admin/stats/scan-risk');
		await expect(
			page.getByText('Casey Checkin', { exact: true }),
		).toBeVisible();
		await expect(page.getByText(/Late duplicate 1/)).toBeVisible();
		await page.getByText('Casey Checkin', { exact: true }).click();
		await expect(page).toHaveURL(
			/\/admin\/stats\/scan-risk\/late-duplicate-e2e$/,
		);
		await expect(
			page.getByText('Successful check-in', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('Suspicious duplicate scan', { exact: true }),
		).toBeVisible();
	});

	test('CHECKIN-007C keeps a cancelled code blocked, then permits a re-registered replacement exactly once', async ({
		page,
		seedRegistration,
	}) => {
		const cancelled = {
			supersededCode: 'E2EOLD01',
			cancelledOn: new Date(
				Date.now() - 24 * 60 * 60 * 1000,
			).toISOString(),
		};
		await seedRegistration({
			...registration,
			uid: 'cancelled-registration-e2e',
			code: 'E2ENEW01',
			cancellation: cancelled,
		});
		await signInAdminViaUi(page, defaultAdminAccount());

		await scanManualCode(page, 'E2EOLD01');
		await expectBlockedRegistration(page, 'E2EOLD01');
		await expect(
			page.getByText('Canceled registration code', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('Contact a DSCS member to resolve this attempt.'),
		).toBeVisible();
		await expect(
			page.getByRole('heading', { name: 'Current blocked attempt' }),
		).toBeVisible();
		await expect(
			page.getByRole('heading', { name: 'Registration canceled' }),
		).toBeVisible();
		await expect(
			page.getByText('Code ending in LD01', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText(/seconds before this attempt/),
		).toBeVisible();
		await page
			.getByRole('button', { name: 'Start Over', exact: true })
			.click();
		await scanManualCode(page, 'E2ENEW01');
		await expectBlockedRegistration(page, 'E2ENEW01');
		await expect(
			page.getByText('Canceled registration code', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('Do not issue tickets or coupons.'),
		).toBeVisible();

		await seedRegistration({
			...registration,
			uid: 'cancelled-registration-e2e',
			code: 'E2ENEW01',
			cancellation: { ...cancelled, reRegistered: true },
		});
		await scanManualCode(page, 'E2ENEW01');
		await expect(page).toHaveURL(/\/admin\/checkin\/review$/);
		await page.getByText('Yes, check in', { exact: true }).click();
		await expect(page).toHaveURL(/\/admin\/checkin\/confirmation$/);

		await seedRegistration({
			...registration,
			uid: 'cancelled-registration-e2e',
			code: 'E2ENEW01',
			cancellation: { ...cancelled, reRegistered: true },
			hasCheckedIn: true,
			checkInDateTime: new Date(
				Date.now() - 10 * 60 * 1000,
			).toISOString(),
		});
		await scanManualCode(page, 'E2ENEW01');
		await expect(
			page.getByText('This ticket was already used.', { exact: true }),
		).toBeVisible();

		await page.goto('/admin/stats/scan-risk');
		await expect(page.getByText(/3 risk attempt/)).toBeVisible();
		await expect(page.getByText(/Canceled code 2/)).toBeVisible();
		await expect(page.getByText(/Late duplicate 1/)).toBeVisible();
		await page.getByText('Casey Checkin', { exact: true }).click();
		await expect(page.getByText('Canceled', { exact: true })).toHaveCount(
			2,
		);
		await expect(
			page.getByText('Suspicious duplicate scan', { exact: true }),
		).toHaveCount(1);
	});

	test('CHECKIN-REVIEW-001 blocks review-disabled shoppers through scan and lookup', async ({
		page,
		request,
		seedRegistration,
		seedAdminUser,
	}) => {
		const uid = 'review-disabled-checkin-e2e';
		const staff = defaultAdminAccount({
			uid: 'review-checkin-e2e',
			emailAddress: 'review-checkin-e2e@test.com',
			roles: ['checkin'],
		});
		await seedAdminUser(staff);
		await seedRegistration({ ...registration, uid, code: 'E2EDIS01' });
		const url = `${E2E_FIRESTORE_EMULATOR_URL}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents/shopperAccess/${uid}`;
		expect(
			(
				await request.patch(url, {
					headers: { Authorization: 'Bearer owner' },
					data: { fields: { disabled: { booleanValue: true } } },
				})
			).ok(),
		).toBe(true);
		await page.goto('/');
		await fillAdminSignInForm(page, staff);
		await page.click('#adminSignInButton');
		await expect(page).toHaveURL(/\/admin\/landing$/);
		await scanManualCode(page, 'E2EDIS01');
		const alert = page.locator('shop-alert > dialog[open]').last();
		await expect(alert).toContainText(
			'There is an issue with this account.',
		);
		await expect(alert).toContainText(
			'Contact a supervisor or DSCS board member.',
		);
		await alert.getByRole('button', { name: 'OK', exact: true }).click();
		await page.goto('/admin/search/by-email');
		await page
			.locator('input[formControlName="emailAddress"]')
			.fill(registration.emailAddress);
		await page.getByRole('form').getByRole('button', { name: 'Search', exact: true }).click();
		await expect(page.locator('.result-item')).toHaveCount(1);
		await page.locator('.result-item').click();
		await expect(
			page.getByText('Yes, check in', { exact: true }),
		).toBeVisible();
		await page.getByText('Yes, check in', { exact: true }).click();
		const checkInError = page.locator('shop-alert > dialog[open]').last();
		await expect(checkInError).toContainText(
			'There is an issue with this account.',
		);
		await expect(checkInError).toContainText(
			'Contact a supervisor or DSCS board member.',
		);
		const dismissButton = checkInError.getByRole('button', {
			name: 'OK',
			exact: true,
		});
		await expect(dismissButton).toBeVisible();
		await expect(page).not.toHaveURL(/\/admin\/checkin\/confirmation/);
		await page.keyboard.press('Tab');
		await expect(dismissButton).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(checkInError).toHaveCount(0);
		await expect(page).toHaveURL(/\/admin\/checkin\/scan$/);
	});

	test('CHECKIN-REVIEW-002 explains a historical registration review cancellation', async ({
		page,
		request,
		seedRegistration,
	}) => {
		const uid = 'review-canceled-checkin-e2e';
		await seedRegistration({
			...registration,
			uid,
			code: 'E2ERVC01',
			cancellation: { supersededCode: 'E2ERVC01' },
		});
		const url = `${E2E_FIRESTORE_EMULATOR_URL}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents/cancellations/${uid}-e2e-cancellation?updateMask.fieldPaths=originalSubmittedOn`;
		expect(
			(
				await request.patch(url, {
					headers: { Authorization: 'Bearer owner' },
					data: {
						fields: {
							originalSubmittedOn: {
								timestampValue: new Date().toISOString(),
							},
						},
					},
				})
			).ok(),
		).toBe(true);
		await signInAdminViaUi(page, defaultAdminAccount());
		await scanManualCode(page, 'E2ERVC01');
		await expect(
			page.getByText(
				'This registration was canceled because the children are registered under a different account.',
			),
		).toBeVisible();
		await expect(
			page.getByText('Contact a supervisor or DSCS board member.'),
		).toBeVisible();
		await expect(
			page.getByText('Do not issue tickets or coupons.'),
		).toBeVisible();
	});
	test('STAFF-007 denies scan risk review to check-in-only staff', async ({
		page,
		seedAdminUser,
	}) => {
		const checkInAccount = defaultAdminAccount({
			uid: 'checkin-only-e2e',
			emailAddress: 'checkin-only-e2e@test.com',

			roles: ['checkin'],
		});
		await seedAdminUser(checkInAccount);
		await page.goto('/');
		await fillAdminSignInForm(page, checkInAccount);
		await page.locator('#adminSignInButton').click();
		await page.waitForURL('**/admin/landing', { timeout: 30000 });
		await expect(page.locator('#checkInNav')).toBeVisible();
		await expect(page.locator('#scanRiskReviewNav')).toHaveCount(0);

		await page.goto('/admin/stats/scan-risk');
		await expect(page).not.toHaveURL(/\/admin\/stats\/scan-risk/);
		await expect(page.locator('#checkInNav')).toBeVisible({
			timeout: 15000,
		});
	});

	test('SCAN-RISK-001 paginates current-season risk summaries and keeps each customer timeline newest first', async ({
		page,
		seedScanRiskHistory,
	}) => {
		await seedScanRiskHistory({
			summaries: [
				{
					customerId: 'scan-mixed-e2e',
					firstName: 'Mixed',
					lastName: 'Attempts',
					emailAddress: 'mixed.attempts-e2e@test.com',
					firstRiskOn: e2eDateTime(12, 18, 16),
					latestRiskOn: e2eDateTime(12, 20, 16),
					lateDuplicateAttemptCount: 2,
					cancelledCodeAttemptCount: 2,
					totalRiskAttemptCount: 4,
					originalCheckInOn: e2eDateTime(12, 15, 16),
				},
				...Array.from({ length: 20 }, (_, index) => ({
					customerId: `scan-page-${index + 1}-e2e`,
					firstName: 'Paged',
					lastName: `Customer ${index + 1}`,
					emailAddress: `scan-page-${index + 1}-e2e@test.com`,
					firstRiskOn: e2eDateTime(12, 19, 23 - index),
					latestRiskOn: e2eDateTime(12, 19, 23 - index, 30),
					lateDuplicateAttemptCount: 1,
					totalRiskAttemptCount: 1,
				})),
				{
					customerId: 'prior-season-scan-e2e',
					firstName: 'Prior',
					lastName: 'Season',
					emailAddress: 'prior.season-e2e@test.com',
					firstRiskOn: e2eDateTime(
						12,
						20,
						15,
						0,
						0,
						E2E_PROGRAM_YEAR - 1,
					),
					latestRiskOn: e2eDateTime(
						12,
						20,
						16,
						0,
						0,
						E2E_PROGRAM_YEAR - 1,
					),
					programYear: E2E_PROGRAM_YEAR - 1,
					lateDuplicateAttemptCount: 1,
					totalRiskAttemptCount: 1,
				},
			],
			attempts: [
				{
					customerId: 'scan-mixed-e2e',
					scannedOn: e2eDateTime(12, 20, 16),
					priorEventOn: e2eDateTime(12, 15, 16),
					outcome: 'duplicate-risk',
					inputMethod: 'manual',
					codeSuffix: 'NEW1',
				},
				{
					customerId: 'scan-mixed-e2e',
					scannedOn: e2eDateTime(12, 20, 15),
					priorEventOn: e2eDateTime(12, 18, 16),
					outcome: 'cancelled',
					inputMethod: 'camera',
					codeSuffix: 'OLD1',
				},
				{
					customerId: 'scan-mixed-e2e',
					scannedOn: e2eDateTime(12, 19, 14),
					priorEventOn: e2eDateTime(12, 15, 16),
					outcome: 'duplicate-risk',
					inputMethod: 'manual',
					codeSuffix: 'NEW1',
				},
				{
					customerId: 'scan-mixed-e2e',
					scannedOn: e2eDateTime(12, 18, 16),
					priorEventOn: e2eDateTime(12, 17, 16),
					outcome: 'cancelled',
					inputMethod: 'camera',
					codeSuffix: 'OLD1',
				},
			],
		});
		await signInAdminViaUi(page, defaultAdminAccount());
		await page.goto('/admin/stats/scan-risk');
		await expect(
			page.getByText('Mixed Attempts', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('4 risk attempt(s)', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('Late duplicate 2', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('Canceled code 2', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('Prior Season', { exact: true }),
		).toHaveCount(0);
		await expect(
			page.getByRole('button', { name: 'Load more', exact: true }),
		).toBeVisible();
		await page
			.getByRole('button', { name: 'Load more', exact: true })
			.click();
		await expect(
			page.getByText('Paged Customer 20', { exact: true }),
		).toBeVisible();

		await page.getByText('Mixed Attempts', { exact: true }).click();
		await expect(page).toHaveURL(
			/\/admin\/stats\/scan-risk\/scan-mixed-e2e$/,
		);
		const timeline = page.locator(
			'.shop-list[aria-label="Customer scan timeline"] .shop-item',
		);
		await expect(timeline).toHaveCount(4);
		await expect(timeline.nth(0).getByRole('heading')).toHaveText(
			'Suspicious duplicate scan',
		);
		await expect(timeline.nth(0)).toContainText('manual');
		await expect(timeline.nth(0)).toContainText('Code ending in NEW1');
		await expect(timeline.nth(1).getByRole('heading')).toHaveText(
			'Canceled',
		);
		await expect(timeline.nth(1)).toContainText('camera');
		await expect(timeline.nth(1)).toContainText('Code ending in OLD1');
	});

	test('CHECKIN-006 checks in an edited registration after staff changes its appointment', async ({
		page,
		seedDateTimeSlots,
		seedRegistration,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'checkin-original-slot',
				programYear: E2E_PROGRAM_YEAR,
				dateTime: e2eDateTime(12, 15, 16),
				maxSlots: 8,
			},
			{
				id: 'checkin-edited-slot',
				programYear: E2E_PROGRAM_YEAR,
				dateTime: e2eDateTime(12, 16, 16),
				maxSlots: 8,
			},
		]);
		await seedRegistration({
			...registration,
			uid: 'edited-checkin-e2e',
			code: 'E2EEDIT1',
		});
		await signInAdminViaUi(page, defaultAdminAccount());
		await scanManualCode(page, 'E2EEDIT1');
		await expect(page).toHaveURL(/\/admin\/checkin\/review$/);

		await page
			.getByRole('button', { name: 'Change Date/Time', exact: true })
			.click();
		const modal = page.locator('shop-modal:not(.popover) > dialog[open]');
		await expect(modal).toBeVisible();
		const editedDay = modal.locator('details').last();
		await editedDay.locator('summary').click();
		await editedDay
			.locator('.shop-list[data-slot="content"] .shop-item')
			.first()
			.click();
		const confirm = page.locator('shop-alert > dialog[open]').last();
		await expect(confirm).toContainText('Confirm Changes');
		await confirm
			.getByRole('button', { name: 'Continue', exact: true })
			.click();
		await expect(modal).toHaveCount(0);

		await page.getByText('Yes, check in', { exact: true }).click();
		await expect(page).toHaveURL(/\/admin\/checkin\/confirmation$/);
		await expect(
			page.getByText('Give the shopper 1 coupon.'),
		).toBeVisible();
	});

	for (const action of ['edit', 'add', 'keyboard'] as const) {
		test(`CHECKIN-CHILD-${action} persists a child-only change at check-in`, async ({
			page,
			request,
			seedRegistration,
		}) => {
			const uid = `child-${action}-checkin-e2e`;
			await seedRegistration({ ...registration, uid });
			await signInAdminViaUi(page, defaultAdminAccount());
			await scanManualCode(page, registration.code);
			await expect(page).toHaveURL(/\/admin\/checkin\/review$/);
			if (action === 'keyboard') {
				const row = page.getByRole('button', { name: /Test Child/ });
				await expect(row).toBeVisible();
				await row.press('Enter');
				const edit = page.getByRole('button', { name: 'Edit', exact: true });
				await expect(edit).toBeVisible();
				await page.keyboard.press('Tab');
				await expect(edit).toBeFocused();
				await page.keyboard.press('Tab');
				await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeFocused();
				await page.keyboard.press('Shift+Tab');
				await page.keyboard.press('Enter');
			} else if (action === 'edit') {
				const row = page.getByRole('button', { name: /Test Child/ });
				await expect(row).toHaveAttribute('aria-expanded', 'false');
				await row.click();
				await expect(row).toHaveAttribute('aria-expanded', 'true');
				await page.getByRole('button', { name: 'Edit', exact: true }).click();
			} else {
				await page
					.getByRole('button', { name: 'Add Child', exact: true })
					.click();
			}
			const modal = page.locator('shop-modal:not(.popover) > dialog[open]');
			await expect(modal).toBeVisible();
			await fillInput(
				page,
				'shop-modal input[formControlName="firstName"]',
				'Updated',
			);
			if (action === 'add') {
				await fillInput(
					page,
					'shop-modal input[formControlName="lastName"]',
					'Child',
				);
				await fillInput(
					page,
					'shop-modal input[formControlName="dateOfBirth"]',
					'2015-01-01',
				);
			}
			const girls = modal.getByRole('radio', { name: 'Girls', exact: true });
			await girls.check();
			if (action === 'keyboard') {
				const boys = modal.getByRole('radio', { name: 'Boys', exact: true });
				await girls.press('ArrowDown');
				await expect(boys).toBeChecked();
				await boys.press('ArrowUp');
				await expect(girls).toBeChecked();
				await expect(boys).not.toBeChecked();
				await page.keyboard.press('Tab');
				await expect(modal.getByRole('button', { name: 'Save Child' })).toBeFocused();
			}
			await modal
				.getByRole('button', { name: 'Save Child', exact: true })
				.click();
			await expect(modal).toHaveCount(0);
			if (action === 'keyboard') {
				await expect(page.getByRole('button', { name: 'Edit', exact: true })).toBeFocused();
				await page.keyboard.press('Escape');
				await expect(page.getByRole('button', { name: /Updated Child/ })).toBeFocused();
			}
			await page.getByText('Yes, check in', { exact: true }).click();
			await expect(page).toHaveURL(/\/admin\/checkin\/confirmation$/);
			await expect(
				page.getByText(
					`Give the shopper ${action === 'add' ? '2 coupons' : '1 coupon'}.`,
					{ exact: true },
				),
			).toBeVisible();
			// Read the emulator directly to prove that confirmation also saved the edit.
			await expect
				.poll(async () => {
					const response = await request.get(
						`${E2E_FIRESTORE_EMULATOR_URL}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents/editedregistrations/${uid}`,
						{
							headers: { Authorization: 'Bearer owner' },
						},
					);
					if (!response.ok()) return [];
					const document = await response.json();
					return (document.fields?.children?.arrayValue?.values ?? [])
						.map(
							(child: {
								mapValue: {
									fields: {
										firstName: { stringValue: string };
									};
								};
							}) => child.mapValue.fields.firstName.stringValue,
						)
						.sort();
				})
				.toEqual(action === 'add' ? ['Test', 'Updated'] : ['Updated']);
		});
	}

	test('CHECKIN-011 lets staff cancel a submitted registration from review and blocks its superseded code', async ({
		page,
		seedRegistration,
	}) => {
		await seedRegistration({
			...registration,
			uid: 'review-cancel-e2e',
			code: 'E2ECAN01',
		});
		await signInAdminViaUi(page, defaultAdminAccount());
		await scanManualCode(page, 'E2ECAN01');
		await expect(page).toHaveURL(/\/admin\/checkin\/review$/);
		await page
			.getByRole('button', { name: 'Cancel Registration', exact: true })
			.click();
		const confirm = page.locator('shop-alert > dialog[open]').last();
		await expect(confirm).toContainText(
			'Deleting this reservation cannot be undone',
		);
		await confirm.getByRole('button', { name: 'Ok', exact: true }).click();
		await expect(page).toHaveURL(/\/admin\/landing$/, { timeout: 20000 });

		await scanManualCode(page, 'E2ECAN01');
		await expect(
			page.getByText('Canceled registration code', { exact: true }),
		).toBeVisible();
		await expect(
			page.getByText('Do not issue tickets or coupons.'),
		).toBeVisible();
	});

	test('ADMIN-PRE-001 persists a staff pre-registration, resets the form, and rejects a duplicate', async ({
		page,
		seedDateTimeSlots,
		inspectRegistrationBoundary,
		inspectRegistrationQrLifecycle,
		inspectQueuedRegistrationEmails,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'pre-register-slot',
				programYear: E2E_PROGRAM_YEAR,
				dateTime: e2eDateTime(12, 16, 16),
				maxSlots: 8,
			},
		]);
		await signInAdminViaUi(page, defaultAdminAccount());
		await page.goto('/admin/pre-registration');
		const chooseTime = async (): Promise<void> => {
			await page.locator('shop-select[formControlName="dateTimeSlot"] button.select-trigger').click();
			await page.locator('dialog.choice-dialog[open]').getByRole('radio').first().click();
			await page
				.locator('dialog.choice-dialog[open]')
				.getByRole('button', { name: 'OK', exact: true })
				.click();
		};
		const enterRegistration = async (): Promise<void> => {
			await fillInput(
				page,
				'input[formControlName="firstName"]',
				'Pre',
			);
			await fillInput(
				page,
				'input[formControlName="lastName"]',
				'Registered',
			);
			await fillInput(
				page,
				'input[formControlName="emailAddress"]',
				'pre.registered-e2e@test.com',
			);
			await fillInput(
				page,
				'input[formControlName="zipCode"]',
				'80202',
			);
			await page.getByText('Pick Agency', { exact: true }).click();
			await page
				.locator('shop-modal:not(.popover) > dialog[open]')
				.getByText('SNAP', { exact: true })
				.click();
			await chooseTime();
			await page.locator('admin-manage-children button.shop-item').click();
			const modal = page.locator('shop-modal:not(.popover) > dialog[open]');
			await expect(modal).toBeVisible({ timeout: 10000 });
			await fillInput(
				modal.page(),
				'shop-modal input[formControlName="firstName"]',
				'Kid',
			);
			await fillInput(
				modal.page(),
				'shop-modal input[formControlName="lastName"]',
				'One',
			);
			const childDateOfBirth = `${E2E_PROGRAM_YEAR - 1}-01-01`;
			await fillInput(
				modal.page(),
				'shop-modal input[formControlName="dateOfBirth"]',
				childDateOfBirth,
			);
			await modal.getByRole('button', { name: /save/i }).click();
		};
		const submit = page.getByText('Yes, continue', { exact: true });
		await enterRegistration();
		const movedTime = e2eDateTime(12, 16, 18);
		await seedDateTimeSlots([{
			id: 'pre-register-slot', programYear: E2E_PROGRAM_YEAR, dateTime: movedTime, maxSlots: 8,
		}]);
		await submit.click();
		const changed = page.locator('shop-alert > dialog[open]');
		await expect(changed).toContainText('The selected appointment has changed.');
		await expect(changed).toContainText('Pick a date and time');
		await changed.getByRole('button', { name: 'OK', exact: true }).press('Enter');
		await expect(page.locator('input[formControlName="firstName"]')).toHaveValue('Pre');
		await expect(page.getByText('Kid One', { exact: true })).toBeVisible();
		await chooseTime();
		await submit.click();
		await expect(page.locator('shop-alert > dialog[open]')).toContainText(
			'Registration Complete',
			{ timeout: 20000 },
		);
		const email = 'pre.registered-e2e@test.com';
		const before = await inspectRegistrationBoundary(email);
		expect(before).toMatchObject({
			authUserCount: 1,
			userDocumentCount: 1,
			registrationCount: 1,
			ownedQrObjectCount: 1,
			searchIndexCount: 1,
		});
		expect(before.registration).toMatchObject({
			firstName: 'Pre',
			lastName: 'Registered',
			emailAddress: email,
			zipCode: '80202',
			dateTimeSlot: { id: 'pre-register-slot', dateTime: movedTime },
		});
		expect(before.registration.children).toEqual([
			expect.objectContaining({
				firstName: 'Kid',
				lastName: 'One',
				dateOfBirth: String(E2E_PROGRAM_YEAR - 1) + '-01-01T00:00:00.000Z',
			}),
		]);
		expect(before.registration.registrationSubmittedOn).toBeTruthy();
		const qr = await inspectRegistrationQrLifecycle(email);
		expect(qr.current.object.exists).toBe(true);
		expect(qr.searchIndex.exists).toBe(true);
		const queued = await inspectQueuedRegistrationEmails(email);
		expect(
			queued.some(
				(entry) =>
					entry.hasConfirmationCode &&
					entry.qrCodeStoragePath === qr.current.path,
			),
		).toBe(true);
		await page
			.locator('shop-alert > dialog[open]')
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await expect(
			page.locator('input[formControlName="firstName"]'),
		).toHaveValue('');
		await expect(page.locator('shop-loading > dialog[open]')).toHaveCount(
			0,
		);
		await expect(page.getByText('Kid One', { exact: true })).toHaveCount(0);
		await enterRegistration();
		await submit.click();
		await expect(page.locator('shop-alert > dialog[open]')).toContainText(
			'This customer already has an account.',
		);
		await page
			.locator('shop-alert > dialog[open]')
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await expect(
			page.locator('input[formControlName="firstName"]'),
		).toHaveValue('Pre');
		const after = await inspectRegistrationBoundary(email);
		expect(after.authUserCount).toBe(before.authUserCount);
		expect(after.registrationCount).toBe(before.registrationCount);
		expect(after.ownedQrObjectCount).toBe(before.ownedQrObjectCount);
		expect(after.emailCount).toBe(before.emailCount);
	});

	for (const loseResponse of [false, true]) {
		test(
			loseResponse
				? 'ADMIN-REG-002 recovers a walk-in after a lost successful response without a second check-in'
				: 'ADMIN-REG-001 completes a staff-created walk-in registration and check-in',
			async ({ page, seedAdminUser, request }) => {
				const account = defaultAdminAccount({
					uid: 'onsite-checkin-staff',
					emailAddress: 'onsite-checkin-staff@test.com',
					roles: ['checkin'],
				});
				await seedAdminUser(account);
				await page.goto('/');
				await fillAdminSignInForm(page, account);
				await page.click('#adminSignInButton');
				await expect(page).toHaveURL(/\/admin\/landing$/);
				await page.goto('/admin/registration');
				await expect(page).toHaveURL(/\/admin\/registration$/);
				await fillInput(
					page,
					'input[formControlName="firstName"]',
					'Walk',
				);
				await fillInput(
					page,
					'input[formControlName="lastName"]',
					'In',
				);
				await fillInput(
					page,
					'input[formControlName="emailAddress"]',
					'walk.in-e2e@test.com',
				);
				await fillInput(
					page,
					'input[formControlName="zipCode"]',
					'80203',
				);
				await page.getByText('Pick Agency', { exact: true }).click();
				await page
					.locator('shop-modal:not(.popover) > dialog[open]')
					.getByText('SNAP', { exact: true })
					.click();
				await page.locator('admin-manage-children button.shop-item').click();
				const modal = page.locator('shop-modal:not(.popover) > dialog[open]');
				await expect(modal).toBeVisible({ timeout: 10000 });
				await fillInput(
					modal.page(),
					'shop-modal input[formControlName="firstName"]',
					'Kid',
				);
				await fillInput(
					modal.page(),
					'shop-modal input[formControlName="lastName"]',
					'Walk',
				);
				const childDateOfBirth = `${E2E_PROGRAM_YEAR - 1}-12-31`;
				await fillInput(
					modal.page(),
					'shop-modal input[formControlName="dateOfBirth"]',
					childDateOfBirth,
				);
				await modal.getByRole('button', { name: /save/i }).click();
				const readCollection = async (
					collection: string,
				): Promise<{ name: string; fields: unknown }[]> => {
					const response = await request.get(
						`${E2E_FIRESTORE_EMULATOR_URL}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents/${collection}`,
						{ headers: { Authorization: 'Bearer owner' } },
					);
					expect(response.ok()).toBe(true);
					return (await response.json()).documents ?? [];
				};
				const assertOneCheckin = async (): Promise<void> => {
					const registrations = await readCollection('onsiteregistrations');
					const checkins = await readCollection('checkins');
					expect(registrations).toHaveLength(1);
					expect(checkins).toHaveLength(1);
					expect(checkins[0].name.split('/').at(-1)).toBe(
						registrations[0].name.split('/').at(-1),
					);
					expect(registrations[0].fields).toMatchObject({
						firstName: { stringValue: 'Walk' },
						lastName: { stringValue: 'In' },
						qrcode: { stringValue: 'onsite' },
					});
					expect(checkins[0].fields).toMatchObject({
						stats: {
							mapValue: { fields: { children: { integerValue: '1' } } },
						},
					});
					const stats = (await readCollection('stats')).find((doc) =>
						doc.name.endsWith('/checkin-' + E2E_PROGRAM_YEAR),
					);
					expect(stats?.fields).toMatchObject({
						dateTimeCount: {
							arrayValue: {
								values: [
									{
										mapValue: {
											fields: {
												customerCount: { integerValue: '1' },
												childCount: { integerValue: '1' },
											},
										},
									},
								],
							},
						},
					});
				};
				if (loseResponse) {
					await page.route(
						'**/us-central1/onSiteRegistration',
						async (route) => {
							const response = await route.fetch();
							expect(response.ok()).toBe(true);
							await assertOneCheckin();
							await route.abort('connectionreset');
						},
						{ times: 1 },
					);
					await page.getByText('Yes, continue', { exact: true }).click();
					await expect(page.locator('shop-alert > dialog[open]')).toContainText(
						'Retry to recover the same family submission.',
					);
					await page.mouse.click(5, 5);
					await expect(page.locator('shop-alert > dialog[open]')).toHaveCount(0);
					await expect(
						page.locator('input[formControlName="firstName"]'),
					).toHaveValue('Walk');
				}
				await page.getByText('Yes, continue', { exact: true }).click();
				await expect(page).toHaveURL(/\/admin\/checkin\/confirmation$/);
				await expect(
					page.getByText('Give the shopper 1 coupon.'),
				).toBeVisible();
				await assertOneCheckin();
			},
		);
	}
});
