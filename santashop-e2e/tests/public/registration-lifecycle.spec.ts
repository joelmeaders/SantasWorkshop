import { test, expect } from '../../fixtures/test-fixtures';
import {
	createAccountViaUi,
	randomAccount,
	signInViaUi,
	signOutViaUi,
} from '../../fixtures/account-helpers';
import {
	addChildViaUi,
	defaultTestChild,
	editChildFirstNameViaUi,
	removeChildViaUi,
	selectAppointmentViaUi,
	fillInput,
	submitRegistrationViaUi,
} from '../../fixtures/registration-helpers';
import { devices, type Page } from '@playwright/test';
import {
	E2E_PROGRAM_YEAR,
	E2E_FIRESTORE_EMULATOR_URL,
	E2E_PROJECT_ID,
	e2eCalendarDateLabel,
	e2eDate,
	e2eDateTime,
} from '../../fixtures/season';

const TEST_PROGRAM_YEAR = E2E_PROGRAM_YEAR;
const testSlotDate = (year: number, day: number, hour: number): string =>
	e2eDateTime(12, day, hour, 0, 0, year);

const refreshPublicParameters = async (page: Page): Promise<void> => {
	await page.evaluate(() => window.dispatchEvent(new Event('online')));
};

const expectPersistedReferral = async (
	page: Page,
	uid: string,
	referredBy: string,
): Promise<void> => {
	const profile = await page.request.get(
		`${E2E_FIRESTORE_EMULATOR_URL}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents/users/${encodeURIComponent(uid)}`,
		{ headers: { Authorization: 'Bearer owner' } },
	);
	expect(profile.ok()).toBe(true);
	expect(await profile.json()).toMatchObject({
		fields: { referredBy: { stringValue: referredBy } },
	});
};

const requireQrDownloadToken = (source: string | null): string => {
	if (!source) throw new Error('Registration QR source is unavailable.');
	const token = new URL(source).searchParams.get('token');
	if (!token)
		throw new Error('Registration QR download token is unavailable.');
	return token;
};

const expectSignInToBeRejected = async (
	page: Page,
	credentials: { emailAddress: string; password: string },
): Promise<void> => {
	await page.goto('/?mode=sign-in');
	await page.locator('#signInEmail').fill(credentials.emailAddress);
	await page.locator('#signInPassword').fill(credentials.password);
	await page.locator('#signInButton').click();
	const errorAlert = page.locator('shop-alert > dialog[open]');
	await expect(errorAlert).toBeVisible({ timeout: 15000 });
	await expect(page).toHaveURL(/\/\?mode=sign-in$/);
	await errorAlert.getByRole('button', { name: 'Ok', exact: true }).click();
};

test.describe('customer registration lifecycle', () => {
	test.beforeEach(async ({ page, clearData, seedScenario, setBookingClock }) => {
		await clearData();
		await seedScenario('create-account-enabled');
		// Run the browser and booking service against the same test season.
		const bookingStart = testSlotDate(TEST_PROGRAM_YEAR, 1, 0);
		await page.clock.install({ time: new Date(bookingStart) });
		await setBookingClock(bookingStart);
	});

	test('BOOKING-CUTOFF rejects elapsed server time with a wrong browser clock and preserves the family for recovery', async ({
		page,
		seedDateTimeSlots,
		setBookingClock,
		inspectRegistrationBoundary,
	}) => {
		const appointment = testSlotDate(TEST_PROGRAM_YEAR, 10, 16);
		await setBookingClock(testSlotDate(TEST_PROGRAM_YEAR, 1, 0));
		await seedDateTimeSlots([
			{
				id: 'cutoff-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: appointment,
				maxSlots: 5,
				enabled: true,
			},
			{
				id: 'recovery-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 11, 16),
				maxSlots: 5,
				enabled: true,
			},
		]);
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'cutoff-slot');
		// Selection age alone does not expire an otherwise eligible appointment.
		await setBookingClock(testSlotDate(TEST_PROGRAM_YEAR, 9, 0));
		await page.evaluate(() => window.dispatchEvent(new Event('online')));
		const freshReview = page.waitForResponse(
			(response) =>
				response.request().method() === 'POST' &&
				response.url().endsWith('/setDraftAppointment'),
		);
		await page.locator('#reviewAndSubmitButton').click();
		const reviewed = await freshReview;
		expect(reviewed.status()).toBe(200);
		const authorization = (await reviewed.request().allHeaders())[
			'authorization'
		];
		await expect(
			page.locator('#completeRegistrationButton'),
		).toBeEnabled();
		const before = await inspectRegistrationBoundary(account.emailAddress);
		await page.clock.setFixedTime(
			new Date(testSlotDate(TEST_PROGRAM_YEAR, 1, 0)),
		);
		await setBookingClock(appointment);
		await page.evaluate(() => window.dispatchEvent(new Event('online')));
		const rejected = page.waitForResponse(
			(response) =>
				response.request().method() === 'POST' &&
				response.url().endsWith('/setDraftAppointment'),
		);
		await page.locator('#reviewAndSubmitButton').click();
		expect((await rejected).status()).toBe(400);
		await expect(page.locator('shop-toast')).toContainText(
			'Your family details are saved',
		);
		// Review blocks the UI first. The final callable independently enforces the same cutoff.
		const rejectedCompletion = await page.request.post(
			reviewed
				.url()
				.replace(/\/setDraftAppointment$/, '/completeRegistration'),
			{
				headers: { authorization },
				data: { data: { mutationId: 'cutoff-after-resume' } },
			},
		);
		expect(rejectedCompletion.status()).toBe(400);
		const after = await inspectRegistrationBoundary(account.emailAddress);
		expect(after.registration).toEqual(before.registration);
		expect(after.emailCount).toBe(0);
		expect(after.searchIndexCount).toBe(0);
		expect(
			after.receipts.filter(
				(receipt) => receipt.operation === 'completeRegistration',
			),
		).toHaveLength(0);
		await page.evaluate(() => window.dispatchEvent(new Event('online')));
		await selectAppointmentViaUi(page, 'recovery-slot');
		await submitRegistrationViaUi(page);
		expect(
			(await inspectRegistrationBoundary(account.emailAddress))
				.registration.children,
		).toEqual(before.registration.children);
	});

	test('BOOKING-LOST-ACK converges after a committed response is discarded and replays the exact receipt after closure', async ({
		page,
		seedDateTimeSlots,
		setBookingClock,
		seedPublicParams,
		inspectRegistrationBoundary,
	}) => {
		const appointment = testSlotDate(TEST_PROGRAM_YEAR, 10, 16);
		await setBookingClock(testSlotDate(TEST_PROGRAM_YEAR, 1, 0));
		await seedDateTimeSlots([
			{
				id: 'lost-ack-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: appointment,
				maxSlots: 5,
				enabled: true,
			},
		]);
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'lost-ack-slot');
		let replay:
			| {
					url: string;
					authorization: string;
					data: { data: { mutationId: string } };
			  }
			| undefined;
		let committed:
			Awaited<ReturnType<typeof inspectRegistrationBoundary>> | undefined;
		let responseDiscarded = false;
		await page.route(
			'**/completeRegistration',
			async (route) => {
				const request = route.request();
				const response = await route.fetch();
				expect(response.ok()).toBe(true);
				expect(await response.json()).toMatchObject({ result: true });
				replay = {
					url: request.url(),
					authorization: (await request.allHeaders())[
						'authorization'
					],
					data: request.postDataJSON() as {
						data: { mutationId: string };
					},
				};
				committed = await inspectRegistrationBoundary(
					account.emailAddress,
				);
				expect(
					committed.registration.registrationSubmittedOn,
				).toBeTruthy();
				expect(committed.receipts).toContainEqual(
					expect.objectContaining({
						id: replay.data.data.mutationId,
						operation: 'completeRegistration',
						result: true,
					}),
				);
				await route.abort('failed');
				responseDiscarded = true;
			},
			{ times: 1 },
		);
		await submitRegistrationViaUi(page);
		await expect.poll(() => responseDiscarded).toBe(true);
		if (!replay || !committed)
			throw new Error('The committed response was not captured.');
		await setBookingClock(appointment);
		await seedPublicParams({ registrationEnabled: false });
		const response = await page.request.post(replay.url, {
			headers: { authorization: replay.authorization },
			data: replay.data,
		});
		expect(response.ok()).toBe(true);
		expect(await response.json()).toMatchObject({ result: true });
		const after = await inspectRegistrationBoundary(account.emailAddress);
		expect(after.registrationCount).toBe(1);
		expect(after.emailCount).toBe(1);
		expect(after.searchIndexCount).toBe(1);
		expect(after.registration.registrationSubmittedOn).toBe(
			committed.registration.registrationSubmittedOn,
		);
		expect(after.receipts).toEqual(committed.receipts);
	});

	test('REG-001 and REG-002 persist a listed referral and reveal registration progress', async ({
		page,
		inspectRegistrationBoundary,
	}) => {
		const account = randomAccount();
		const referral = 'School - Denver Public Schools (DPS)';
		await createAccountViaUi(page, account, referral);
		await page.reload();

		await expect(page.locator('#children-heading')).toBeVisible({
			timeout: 15000,
		});
		await expect(page.locator('#appointment-heading')).toBeVisible();
		await expect(page.locator('#review-heading')).toBeVisible();
		const { uid } = await inspectRegistrationBoundary(account.emailAddress);
		await expectPersistedReferral(page, uid, referral);
	});

	test('REG-003 persists an alternate referral value', async ({
		page,
		inspectRegistrationBoundary,
	}) => {
		const account = randomAccount();
		await createAccountViaUi(
			page,
			account,
			'Other',
			'Neighborhood friend',
		);
		await page.reload();

		await expect(page.locator('#children-heading')).toBeVisible({
			timeout: 15000,
		});
		const { uid } = await inspectRegistrationBoundary(account.emailAddress);
		await expectPersistedReferral(page, uid, 'Other:Neighborhood friend');
	});

	test('REG-004 blocks final review until required registration data exists', async ({
		page,
		inspectRegistrationBoundary,
	}) => {
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await page.goto('/pre-registration/overview#review');

		await expect(page).toHaveURL(/\/pre-registration\/overview(?:#review)?$/);
		await expect(page.locator('#review-heading')).toBeVisible({
			timeout: 15000,
		});
		const submitCard = page.locator('app-submit-card');
		await expect(submitCard).toContainText(
			'Add a valid child and choose an appointment before reviewing your registration.',
		);
		await expect(page.locator('#reviewAndSubmitButton')).toHaveCount(0);
		await expect(
			submitCard.getByRole('button', {
				name: 'Review registration',
				exact: true,
			}),
		).toHaveCount(0);
		await expect(page.locator('#completeRegistrationButton')).toHaveCount(0);
		const state = await inspectRegistrationBoundary(account.emailAddress);
		expect(state.registration).toMatchObject({
			children: [],
			dateTimeSlot: null,
			registrationSubmittedOn: null,
		});
		expect(state.emailCount).toBe(0);
	});

	test('CHILD-001 through CHILD-003 add, edit, and remove an eligible child', async ({
		page,
	}) => {
		await createAccountViaUi(page, randomAccount());
		const child = defaultTestChild();

		await addChildViaUi(page, child);
		await editChildFirstNameViaUi(
			page,
			`${child.firstName} ${child.lastName}`,
			'Dasher',
		);
		await expect(
			page.getByText(`Dasher ${child.lastName}`, { exact: true }),
		).toBeVisible({ timeout: 15000 });
		await removeChildViaUi(page, `Dasher ${child.lastName}`);
	});

	test('CHILD-004 rejects an ineligible birth date', async ({ page }) => {
		await createAccountViaUi(page, randomAccount());
		await page.goto('/pre-registration/overview#children');
		await page.locator('app-children-card [data-open-add-child]').click();
		const childForm = page.locator('dialog.shop-modal[open] form');
		await expect(childForm).toBeVisible({ timeout: 15000 });
		await childForm.locator('input[formControlName="firstName"]').fill('Too');
		await childForm.locator('input[formControlName="lastName"]').fill('Old');
		const birthDate = childForm.locator(
			'input[formControlName="dateOfBirth"]',
		);
		const saveButton = childForm.locator('button[type="submit"]');
		await fillInput(birthDate, e2eDate(6, 15, TEST_PROGRAM_YEAR - 8));
		const boys = childForm.getByRole('radio', { name: 'For Boys', exact: true });
		const girls = childForm.getByRole('radio', { name: 'For Girls', exact: true });
		await boys.check();
		await expect(saveButton).toBeEnabled();
		await boys.press('Tab');
		await expect(saveButton).toBeFocused();
		await page.keyboard.press('Shift+Tab');
		await expect(boys).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await expect(girls).toBeChecked();
		await expect(boys).not.toBeChecked();
		await expect(saveButton).toBeEnabled();

		await fillInput(birthDate, e2eDate(12, 31, TEST_PROGRAM_YEAR - 12));
		await expect(saveButton).toBeDisabled();
		await expect(childForm.locator('.shop-radio-group')).toHaveCount(0);
	});

	test('APPT-001 through SUB-002 complete a valid reservation and show confirmation', async ({
		page,
		seedDateTimeSlots,
		inspectRegistrationQrLifecycle,
		inspectQueuedRegistrationEmails,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'public-slot-1',
				programYear: E2E_PROGRAM_YEAR,
				dateTime: e2eDateTime(12, 6, 16),
				lastUpdated: e2eDateTime(12, 1, 0),
				maxSlots: 10,
				slotsReserved: 2,
				enabled: true,
			},
			{
				id: 'public-slot-2',
				programYear: E2E_PROGRAM_YEAR,
				dateTime: e2eDateTime(12, 7, 16),
				lastUpdated: e2eDateTime(12, 1, 0),
				maxSlots: 10,
				slotsReserved: 3,
				enabled: true,
			},
			{
				id: 'disabled-slot',
				programYear: E2E_PROGRAM_YEAR,
				dateTime: e2eDateTime(12, 8, 16),
				lastUpdated: e2eDateTime(12, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: false,
			},
			{
				id: 'other-season-slot',
				programYear: E2E_PROGRAM_YEAR - 1,
				dateTime: e2eDateTime(12, 7, 16, 0, 0, E2E_PROGRAM_YEAR - 1),
				lastUpdated: e2eDateTime(12, 1, 0, 0, 0, E2E_PROGRAM_YEAR - 1),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		const child = defaultTestChild({ dateOfBirth: `${E2E_PROGRAM_YEAR - 11}-01-01` });
		const account = randomAccount();
		const updatedEmailAddress = `updated-${account.emailAddress}`;
		await createAccountViaUi(page, account);
		await addChildViaUi(page, child);

		await page.goto('/pre-registration/overview#appointment');
		await expect(page.locator('app-schedule-card .shop-list [data-select-slot-id]')).toHaveCount(2, {
			timeout: 15000,
		});
		await selectAppointmentViaUi(page, 'public-slot-1');
		await page.goto('/pre-registration/overview#review');
		const submitCard = page.locator('app-submit-card');
		await page.locator('#reviewAndSubmitButton').click();
		await expect(submitCard.getByText(account.emailAddress, { exact: true })).toBeVisible();
		await submitCard
			.getByRole('button', { name: 'Update email', exact: true })
			.click();
		await submitCard
			.locator('input[formControlName="emailAddress"]')
			.fill(updatedEmailAddress);
		await submitCard
			.locator('input[formControlName="password"]')
			.fill(account.password);
		await submitCard
			.getByRole('button', { name: 'Save email', exact: true })
			.click();
		await expect(
			submitCard.getByText(updatedEmailAddress, { exact: true }),
		).toBeVisible({ timeout: 30000 });
		await submitRegistrationViaUi(page);

		const ticket = page.getByRole('img', { name: 'Registration QR Code', exact: true });
		await expect(ticket).toHaveAttribute('alt', 'Registration QR Code');
		await page.setViewportSize({ width: 640, height: 360 });
		await ticket.evaluate(async (image: HTMLImageElement) => {
			await image.decode();
			image.scrollIntoView({ block: 'center', behavior: 'instant' });
		});
		await expect(ticket).toBeInViewport({ ratio: 1 });
		await expect(
			page
				.locator('app-confirmation')
				.getByText(`${child.firstName} ${child.lastName}`, {
					exact: true,
				}),
		).toBeVisible();
		await expect(page.locator('app-confirmation')).toContainText(
			e2eCalendarDateLabel(1, 1, E2E_PROGRAM_YEAR - 11),
		);
		await expect(page.locator('#eventInformationButton')).toBeVisible();
		const lifecycle = await inspectRegistrationQrLifecycle(updatedEmailAddress);
		expect(lifecycle.registration.hasSubmittedRegistration).toBe(true);
		expect(lifecycle.registration.cancelled).toBe(false);
		expect(lifecycle.searchIndex.exists).toBe(true);
		expect(lifecycle.current.path).toBeTruthy();
		const queuedConfirmation = (await inspectQueuedRegistrationEmails(
			updatedEmailAddress,
		)).find((email) => email.hasConfirmationCode);
		expect(queuedConfirmation?.qrCodeStoragePath).toBe(lifecycle.current.path);
	});

	test('APPT-004 two first-time shoppers can submit the same last available appointment without duplicates', async ({
		page,
		browser,
		baseURL,
		seedDateTimeSlots,
		inspectRegistrationBoundary,
		inspectRegistrationQrLifecycle,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'last-public-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 7, 16),
				maxSlots: 1,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		const peer = await browser.newContext({
			...devices['Pixel 5'],
			baseURL,
			timezoneId: 'America/Denver',
		});
		try {
			const other = await peer.newPage();
			await other.clock.install({
				time: new Date(testSlotDate(TEST_PROGRAM_YEAR, 1, 0)),
			});
			const shoppers = [
				{ page, account: randomAccount() },
				{ page: other, account: randomAccount() },
			];
			await Promise.all(
				shoppers.map(async ({ page: shopperPage, account }) => {
					await createAccountViaUi(shopperPage, account);
					await addChildViaUi(shopperPage, defaultTestChild());
					await selectAppointmentViaUi(shopperPage, 'last-public-slot');
					await shopperPage.goto('/pre-registration/overview#review');
					await shopperPage.locator('#reviewAndSubmitButton').click();
					await expect(
						shopperPage.locator('#completeRegistrationButton'),
					).toBeEnabled();
				}),
			);

			// Both shoppers saw the same available appointment before either submitted.
			await Promise.all(
				shoppers.map(async ({ page: shopperPage }) => {
					await shopperPage.locator('#completeRegistrationButton').click();
					await expect(shopperPage.locator('#registrationQrCode')).toBeVisible({
						timeout: 45000,
					});
				}),
			);

			const records = await Promise.all(
				shoppers.map(({ account }) =>
					inspectRegistrationBoundary(account.emailAddress),
				),
			);
			expect(new Set(records.map((record) => record.uid)).size).toBe(2);
			expect(new Set(records.flatMap((record) => record.qrPaths)).size).toBe(2);
			for (const [index, record] of records.entries()) {
				expect(record).toMatchObject({
					authUserCount: 1,
					userDocumentCount: 1,
					registrationCount: 1,
					ownedQrObjectCount: 1,
					searchIndexCount: 1,
					registration: {
						emailAddress: shoppers[index].account.emailAddress,
						dateTimeSlot: { id: 'last-public-slot' },
						cancelledOn: null,
					},
				});
				expect(record.registration.children).toHaveLength(1);
				expect(record.registration.registrationSubmittedOn).toBeTruthy();
			}
			// Availability counters are reconciled later; overbooking is allowed.
			const slot = await inspectRegistrationQrLifecycle(
				shoppers[0].account.emailAddress,
			);
			expect(slot.slots.current).toMatchObject({
				maxSlots: 1,
				slotsReserved: 0,
			});
		} finally {
			await peer.close();
		}
	});

	test('REG-005 and SUB-004 keep a submitted registration out of draft routes', async ({
		page,
		seedDateTimeSlots,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'guard-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 7, 16),
				lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		await createAccountViaUi(page, randomAccount());
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'guard-slot');
		await submitRegistrationViaUi(page);

		await page.goto('/pre-registration/children');
		await expect(page).toHaveURL(/\/pre-registration\/confirmation$/);
		await page.goto('/pre-registration/submit');
		await expect(page).toHaveURL(/\/pre-registration\/confirmation$/);
	});

	test('CONF-001 protects confirmation routes until registration is submitted', async ({
		page,
	}) => {
		await createAccountViaUi(page, randomAccount());

		for (const route of [
			'/pre-registration/confirmation',
			'/pre-registration/confirmation#event-information',
		]) {
			await page.goto(route);
			await expect(page).toHaveURL(/\/pre-registration\/overview$/);
		}
	});

	test('CONF-002 opens event information from the submitted confirmation', async ({
		page,
		seedDateTimeSlots,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'event-information-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 7, 16),
				lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		await createAccountViaUi(page, randomAccount());
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'event-information-slot');
		await submitRegistrationViaUi(page);

		const eventInformation = page.locator('#event-information');
		const heading = eventInformation.getByRole('heading', {
			name: 'Event information',
			exact: true,
		});
		await expect(heading).not.toBeInViewport();
		await page.click('#eventInformationButton');
		await expect(heading).toBeInViewport({ ratio: 1 });
		await expect(eventInformation).toBeFocused();
		await expect(page).toHaveURL(/\/pre-registration\/confirmation$/);
		await expect(
			page.locator('#event-information').getByRole('link', { name: /FAQ/i }),
		).toBeVisible();
	});

	test('SUB-005 changes a submitted appointment when the control is enabled', async ({
		page,
		seedDateTimeSlots,
		inspectRegistrationQrLifecycle,
		inspectQueuedRegistrationEmails,
	}) => {
		const currentSlotDate = testSlotDate(TEST_PROGRAM_YEAR, 6, 16);
		const targetSlotDate = testSlotDate(TEST_PROGRAM_YEAR, 7, 16);
		const alternative = {
			id: 'submitted-target-slot',
			programYear: TEST_PROGRAM_YEAR,
			dateTime: targetSlotDate,
			lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
			maxSlots: 10,
			slotsReserved: 1,
			enabled: true,
		};
		await seedDateTimeSlots([
			{ ...alternative, id: 'submitted-current-slot', dateTime: currentSlotDate },
			alternative,
		]);
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'submitted-current-slot');
		await submitRegistrationViaUi(page);

		const changeButton = page
			.locator('app-confirmation')
			.getByRole('button', { name: 'Change Date & Time', exact: true });
		await expect(changeButton).toBeVisible({ timeout: 15000 });
		await changeButton.click();

		await expect(page.locator('shop-alert > dialog[open]')).toHaveCount(0);

		const modal = page.locator('shop-modal:not(.popover) > dialog[open]').filter({
			has: page.locator('app-change-datetime-modal'),
		});
		await expect(modal).toBeVisible({ timeout: 15000 });
		await expect(modal).toContainText('Your current appointment stays booked');
		const targetSlot = modal.locator('[data-change-slot-id="submitted-target-slot"]');
		await expect(targetSlot).toBeEnabled();

		// A populated picker stays stable until it is reopened.
		await seedDateTimeSlots([{ ...alternative, slotsReserved: 10 }]);
		await page.clock.fastForward(60_000);
		await expect(targetSlot).toBeEnabled();
		await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(modal).toHaveCount(0);
		await changeButton.click();
		await expect(modal).toContainText('All other spots are full');
		await expect(modal.locator('.shop-accordion-group')).toHaveCount(0);
		const facebook = modal.getByRole('link', { name: 'Facebook', exact: true });
		await expect(facebook).toHaveAttribute('href', 'https://www.facebook.com/denversantaclausshop');
		await expect(facebook).toHaveAttribute('target', '_blank');
		const unchanged = await inspectRegistrationQrLifecycle(account.emailAddress);
		expect(unchanged.registration.dateTimeSlot?.id).toBe('submitted-current-slot');

		await seedDateTimeSlots([alternative]);
		await page.clock.fastForward(60_000);
		const targetDay = new Date(targetSlotDate).toLocaleDateString('en-US', {
			day: 'numeric',
			month: 'long',
			timeZone: 'America/Denver',
			weekday: 'long',
		});
		const targetAccordion = modal
			.locator('details')
			.filter({ hasText: targetDay });
		await expect(targetAccordion).toBeAttached({ timeout: 15000 });
		await targetAccordion.locator('summary').click();
		await expect(targetSlot).toBeVisible({ timeout: 10000 });
		await targetSlot.click();

		await expect(modal).toHaveCount(0, { timeout: 15000 });
		const successAlert = page.locator('shop-alert > dialog[open]');
		await expect(successAlert).toContainText(
			'Your registration has been updated!',
			{ timeout: 30000 },
		);
		await successAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();

		await page.reload();
		await expect(page.locator('#registrationQrCode')).toBeVisible({
			timeout: 15000,
		});
		await changeButton.click();
		const reopenedModal = page.locator('shop-modal:not(.popover) > dialog[open]').filter({
			has: page.locator('app-change-datetime-modal'),
		});
		await expect(reopenedModal).toBeVisible({ timeout: 15000 });
		await expect(reopenedModal.locator('.shop-card h2')).toContainText(
			targetDay,
		);
		const lifecycle = await inspectRegistrationQrLifecycle(account.emailAddress);
		expect(lifecycle.registration.dateTimeSlot?.id).toBe(
			'submitted-target-slot',
		);
		expect(lifecycle.registration.previousDateTimeSlot?.id).toBe(
			'submitted-current-slot',
		);
		expect(lifecycle.slots.current?.slotsReserved).toBe(1);
		expect(lifecycle.slots.previous?.slotsReserved).toBe(1);
		const followUpEmail = (await inspectQueuedRegistrationEmails(
			account.emailAddress,
		)).find((email) => email.queueSource === 'date-time-change');
		expect(followUpEmail?.deliveryState).toBe('queued');
		expect(followUpEmail?.hasConfirmationCode).toBe(true);
		expect(followUpEmail?.qrCodeStoragePath).toBe(lifecycle.current.path);
	});

	test('REG-006 notifies and signs out a checked-in customer', async ({
		page,
		seedCheckIn,
		seedDateTimeSlots,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'checked-in-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 8, 16),
				lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'checked-in-slot');
		await submitRegistrationViaUi(page);

		await seedCheckIn(account.emailAddress);
		await page.clock.fastForward(60_000);
		const checkInAlert = page.locator('shop-alert > dialog[open]');
		await expect(checkInAlert).toContainText(
			'Your check-in is confirmed.',
			{ timeout: 15000 },
		);
		await checkInAlert
			.getByRole('button', { name: 'Ok', exact: true })
			.click();
		await expect(page).toHaveURL(/\/\?mode=sign-in/, { timeout: 30000 });
		await expect(page.locator('#signInButton')).toBeVisible();

		await page.goto('/pre-registration/children');
		await expect(page).toHaveURL(
			(url) =>
				url.pathname === '/' &&
				url.searchParams.get('mode') === 'sign-in' &&
				url.searchParams.get('returnUrl') === '/pre-registration/children',
			{ timeout: 15000 },
		);
	});

	test('SUB-006 hides appointment changes and cancellation after check-in', async ({
		page,
		seedCheckIn,
		seedDateTimeSlots,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'checked-in-controls-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 11, 16),
				lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'checked-in-controls-slot');
		await submitRegistrationViaUi(page);

		await seedCheckIn(account.emailAddress);
		await page.clock.fastForward(60_000);
		await expect(page.locator('#changeRegistrationButton')).toBeHidden({
			timeout: 15000,
		});
		await expect(page.locator('#cancelRegistrationButton')).toBeHidden({
			timeout: 15000,
		});
		const checkInAlert = page.locator('shop-alert > dialog[open]');
		await checkInAlert
			.getByRole('button', { name: 'Ok', exact: true })
			.click();
		await expect(page).toHaveURL(/\/\?mode=sign-in/, { timeout: 30000 });
	});

	test('REG-007 resumes an incomplete registration in a new browser context', async ({
		page,
		browser,
	}) => {
		const account = randomAccount();
		await createAccountViaUi(page, account);

		const context = await browser.newContext({
			baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4100',
		});
		try {
			const resumedPage = await context.newPage();
			await signInViaUi(resumedPage, account);
			await expect(
				resumedPage.locator('#children-heading'),
			).toBeVisible({
				timeout: 15000,
			});
			await expect(
				resumedPage.locator('#appointment-heading'),
			).toBeVisible();
			await resumedPage.goto('/pre-registration/submit');
			await expect(resumedPage).toHaveURL(
				/\/pre-registration\/overview$/,
				{
					timeout: 30000,
				},
			);
		} finally {
			await context.close();
		}
	});

	test('SUB-005 hides the change control when runtime changes are disabled', async ({
		page,
		seedDateTimeSlots,
		seedPublicParams,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'change-disabled-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 9, 16),
				lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		await createAccountViaUi(page, randomAccount());
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'change-disabled-slot');
		await submitRegistrationViaUi(page);

		const changeButton = page
			.locator('app-confirmation')
			.getByRole('button', { name: 'Change Date & Time', exact: true });
		await expect(changeButton).toBeVisible({ timeout: 15000 });

		await seedPublicParams({
			registrationEnabled: true,
			maintenanceModeEnabled: false,
			weatherModeEnabled: false,
			createAccountEnabled: true,
			admin: {
				checkinEnabled: true,
				onsiteRegistrationEnabled: true,
				preRegistrationEnabled: true,
				allowCancelRegistration: true,
				allowChangeRegistration: false,
			},
		});
		await refreshPublicParameters(page);
		await expect(changeButton).toBeHidden({ timeout: 15000 });
	});

	test('SUB-007 cancels a submitted registration only while the runtime control is enabled', async ({
		page,
		seedDateTimeSlots,
		seedPublicParams,
		inspectRegistrationQrLifecycle,
		inspectQueuedRegistrationEmails,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'cancellation-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 10, 16),
				lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'cancellation-slot');
		await submitRegistrationViaUi(page);
		await expect(page.locator('#registrationQrCode')).toHaveAttribute(
			'src',
			/.+/,
			{ timeout: 15000 },
		);
		const originalQrSource = await page.locator('#registrationQrCode').getAttribute('src');
		const originalQrDownloadToken = requireQrDownloadToken(originalQrSource);
		const beforeCancellation = await inspectRegistrationQrLifecycle(
			account.emailAddress,
		);
		expect(beforeCancellation.current.code).toBeTruthy();
		expect(beforeCancellation.current.path).toBeTruthy();
		expect(beforeCancellation.current.object.exists).toBe(true);
		expect(beforeCancellation.current.object.md5Hash).toBeTruthy();
		expect(beforeCancellation.current.object.cacheControl).toBe(
			'no-store, max-age=0, must-revalidate',
		);
		expect(beforeCancellation.current.object.contentType).toBe('image/png');
		expect(beforeCancellation.current.object.width).toBe(600);
		expect(beforeCancellation.current.object.height).toBe(600);
		const initialConfirmation = (await inspectQueuedRegistrationEmails(
			account.emailAddress,
		)).find((email) => email.hasConfirmationCode);
		expect(initialConfirmation?.qrCodeStoragePath).toBe(
			beforeCancellation.current.path,
		);

		const cancelButton = page.locator('#cancelRegistrationButton');
		await seedPublicParams({
			admin: {
				checkinEnabled: true,
				onsiteRegistrationEnabled: true,
				preRegistrationEnabled: true,
				allowCancelRegistration: false,
				allowChangeRegistration: true,
			},
		});
		await refreshPublicParameters(page);
		await expect(cancelButton).toBeHidden({ timeout: 15000 });
		await seedPublicParams({
			admin: {
				checkinEnabled: true,
				onsiteRegistrationEnabled: true,
				preRegistrationEnabled: true,
				allowCancelRegistration: true,
				allowChangeRegistration: true,
			},
		});
		await refreshPublicParameters(page);
		await expect(cancelButton).toBeVisible({ timeout: 15000 });
		await cancelButton.click();
		const confirmationAlert = page.locator('shop-alert > dialog[open]');
		await expect(confirmationAlert).toContainText(
			'Cancelling your registration',
		);
		await confirmationAlert
			.getByRole('button', { name: 'Confirm', exact: true })
			.click();
		await expect(page).toHaveURL(/\/pre-registration\/overview$/, {
			timeout: 30000,
		});
		await expect(
			page.locator('app-overview #registrationQrCode'),
		).toHaveCount(0);

		const afterCancellation = await inspectRegistrationQrLifecycle(
			account.emailAddress,
		);
		expect(afterCancellation.latestCancellation).toBeDefined();
		expect(afterCancellation.latestCancellation?.supersededPath).toBe(
			beforeCancellation.current.path,
		);
		expect(afterCancellation.latestCancellation?.supersededCode).toBe(
			beforeCancellation.current.code,
		);
		expect(afterCancellation.latestCancellation?.replacementCode).toBe(
			beforeCancellation.current.code,
		);
		expect(afterCancellation.latestCancellation?.replacementPath).toBe(
			beforeCancellation.current.path,
		);
		expect(afterCancellation.latestCancellation?.supersededObject.exists).toBe(true);
		expect(afterCancellation.latestCancellation?.replacementObject.exists).toBe(true);
		expect(afterCancellation.latestCancellation?.supersededObject.md5Hash).toBe(
			beforeCancellation.current.object.md5Hash,
		);
		expect(afterCancellation.latestCancellation?.replacementObject.md5Hash).toBe(
			beforeCancellation.current.object.md5Hash,
		);
		expect(afterCancellation.latestCancellation?.supersededObject.cacheControl).toBe(
			'no-store, max-age=0, must-revalidate',
		);
		expect(afterCancellation.latestCancellation?.supersededObject.contentType).toBe(
			'image/png',
		);
		expect(afterCancellation.latestCancellation?.supersededObject.width).toBe(600);
		expect(afterCancellation.latestCancellation?.supersededObject.height).toBe(600);
		expect(afterCancellation.latestCancellation?.supersededObject.matchesCancelledAsset).toBe(false);
		expect(afterCancellation.latestCancellation?.replacementObject.cacheControl).toBe(
			'no-store, max-age=0, must-revalidate',
		);
		expect(afterCancellation.latestCancellation?.replacementObject.contentType).toBe(
			'image/png',
		);
		expect(afterCancellation.latestCancellation?.replacementObject.width).toBe(600);
		expect(afterCancellation.latestCancellation?.replacementObject.height).toBe(600);
		expect(afterCancellation.latestCancellation?.replacementObject.matchesCancelledAsset).toBe(false);
		expect(afterCancellation.current.code).toBe(beforeCancellation.current.code);
		expect(afterCancellation.current.path).toBe(beforeCancellation.current.path);
		expect(afterCancellation.current.object.md5Hash).toBe(
			beforeCancellation.current.object.md5Hash,
		);
		expect(afterCancellation.current.object.matchesCancelledAsset).toBe(false);
		expect(afterCancellation.registration.hasSubmittedRegistration).toBe(false);
		expect(afterCancellation.registration.cancelled).toBe(true);
		expect(afterCancellation.searchIndex.exists).toBe(false);
		expect(afterCancellation.cancellationHistory).toHaveLength(1);
		const cancellationEmail = (await inspectQueuedRegistrationEmails(
			account.emailAddress,
		)).find((email) => email.queueSource === 'registration-cancellation');
		expect(cancellationEmail?.deliveryState).toBe('queued');
		expect(cancellationEmail?.qrCodeStoragePath).toBeUndefined();

		await selectAppointmentViaUi(page, 'cancellation-slot');
		await submitRegistrationViaUi(page);
		await expect(page.locator('#registrationQrCode')).toHaveAttribute(
			'src',
			/.+/,
			{ timeout: 15000 },
		);
		const replacementQrSource = await page.locator('#registrationQrCode').getAttribute('src');
		expect(replacementQrSource).toBeTruthy();
		expect(replacementQrSource).toBe(originalQrSource);
		expect(requireQrDownloadToken(replacementQrSource)).toBe(originalQrDownloadToken);
		const afterResubmission = await inspectRegistrationQrLifecycle(
			account.emailAddress,
		);
		expect(afterResubmission.current.path).toBe(beforeCancellation.current.path);
		expect(afterResubmission.current.code).toBe(beforeCancellation.current.code);
		expect(afterResubmission.current.object.exists).toBe(true);
		expect(afterResubmission.current.object.md5Hash).toBe(
			beforeCancellation.current.object.md5Hash,
		);
		expect(afterResubmission.current.object.matchesCancelledAsset).toBe(false);
		expect(afterResubmission.registration.hasSubmittedRegistration).toBe(true);
		expect(afterResubmission.registration.cancelled).toBe(false);
		expect(afterResubmission.searchIndex.exists).toBe(true);
		expect(afterResubmission.cancellationHistory).toHaveLength(1);
		const reregistrationConfirmation = (await inspectQueuedRegistrationEmails(
			account.emailAddress,
		)).find(
			(email) =>
				email.hasConfirmationCode &&
				email.qrCodeStoragePath === afterResubmission.current.path,
		);
		expect(reregistrationConfirmation?.qrCodeStoragePath).toBe(
			afterResubmission.current.path,
		);
	});

	test('PROFILE-001 exposes profile and help from the authenticated menu', async ({
		page,
	}) => {
		await createAccountViaUi(page, randomAccount());

		await page.click('#menuButton');
		await page.getByText('My Account', { exact: true }).click();
		await expect(page).toHaveURL(/\/pre-registration\/profile$/);
		await expect(
			page.getByRole('heading', { name: 'My Account', exact: true }),
		).toBeVisible();
		await expect(page.locator('shop-modal.popover > dialog[open]')).toHaveCount(0);

		await page.click('#menuButton');
		const menu = page.locator('shop-modal.popover > dialog[open]');
		await expect(menu).toHaveCount(1);
		await menu.getByRole('button', { name: 'Help', exact: true }).click();
		await expect(page.locator('shop-modal app-help')).toBeVisible();
		await expect(
			page.locator(
				'shop-modal .shop-button[href="https://www.facebook.com/denversantaclausshop/"]',
			),
		).toBeVisible();
		const helpModal = page.locator('shop-modal:not(.popover) > dialog[open]').filter({
			has: page.locator('app-help'),
		});
		await helpModal.getByRole('button', { name: 'Go Back', exact: true }).click();
		await expect(helpModal).toBeHidden();
	});

	test('PROFILE-002 persists changed name and zip code in the staff search index', async ({
		page,
		seedDateTimeSlots,
		inspectRegistrationQrLifecycle,
	}) => {
		await seedDateTimeSlots([
			{
				id: 'profile-index-slot',
				programYear: TEST_PROGRAM_YEAR,
				dateTime: testSlotDate(TEST_PROGRAM_YEAR, 9, 16),
				lastUpdated: testSlotDate(TEST_PROGRAM_YEAR, 1, 0),
				maxSlots: 10,
				slotsReserved: 0,
				enabled: true,
			},
		]);
		const account = randomAccount();
		await createAccountViaUi(page, account);
		await addChildViaUi(page, defaultTestChild());
		await selectAppointmentViaUi(page, 'profile-index-slot');
		await submitRegistrationViaUi(page);
		await page.goto('/pre-registration/profile');

		await page
			.locator('input[formControlName="firstName"]')
			.fill('Dasher');
		await page
			.locator('input[formControlName="lastName"]')
			.fill('Reindeer');
		await page
			.locator('input[formControlName="zipCode"]')
			.fill('80209');
		const profilePanel = page.locator('details').first();
		const saveButton = profilePanel.getByRole('button', {
			name: 'Save Changes',
			exact: true,
		});
		await expect(saveButton).toBeEnabled({
			timeout: 15000,
		});
		await saveButton.click();
		await expect(page).toHaveURL(/\/pre-registration\/profile$/);

		const profile = page.locator('app-profile');
		await expect(
			profile.locator(
				'input[formControlName="firstName"]',
			),
		).toHaveValue('Dasher', { timeout: 30000 });
		await expect(
			profile.locator(
				'input[formControlName="lastName"]',
			),
		).toHaveValue('Reindeer', { timeout: 30000 });
		await expect(
			profile.locator(
				'input[formControlName="zipCode"]',
			),
		).toHaveValue('80209', { timeout: 30000 });
		await expect
			.poll(
				async () =>
					(
						await inspectRegistrationQrLifecycle(account.emailAddress)
					).searchIndex,
				{
					timeout: 30000,
				},
			)
			.toMatchObject({
				exists: true,
				firstName: 'dasher',
				lastName: 'reindeer',
				displayFirstName: 'Dasher',
				displayLastName: 'Reindeer',
				zip: '80209',
			});
		const lifecycle = await inspectRegistrationQrLifecycle(account.emailAddress);
		expect(lifecycle.searchIndex).toMatchObject({
			exists: true,
			customerId: lifecycle.uid,
		});
	});

	test('PROFILE-003 changes the email address after password reauthentication', async ({
		page,
	}) => {
		const account = randomAccount();
		const replacement = randomAccount();
		await createAccountViaUi(page, account);
		await page.goto('/pre-registration/profile');
		const emailPanel = page
			.locator('details')
			.filter({ has: page.locator('input[formControlName="emailAddress"]') });
		await emailPanel.locator('summary').click();

		await page
			.locator('input[formControlName="emailAddress"]')
			.fill(replacement.emailAddress);
		await page
			.locator('input[formControlName="password"]')
			.fill(account.password);
		await emailPanel
			.getByRole('button', { name: 'Save Changes', exact: true })
			.click();

		const alert = page.locator('shop-alert > dialog[open]');
		await expect(alert).toContainText('Your email address was updated', {
			timeout: 15000,
		});
		await alert.getByRole('button', { name: 'Ok', exact: true }).click();
		await expect(page).toHaveURL(/\/pre-registration\/profile$/);
		await expect(
			emailPanel.locator('summary small'),
		).toContainText(replacement.emailAddress, { timeout: 30000 });

		await signOutViaUi(page);
		await expectSignInToBeRejected(page, account);
		await signInViaUi(page, {
			emailAddress: replacement.emailAddress,
			password: account.password,
		});
		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
	});

	for (const origin of ['profile', 'overview'] as const) {
		test(`PROFILE-005 restores a usable email retry after token invalidation from ${origin}`, async ({
			page,
			inspectRegistrationBoundary,
			seedDateTimeSlots,
		}) => {
			const account = randomAccount();
			const target = randomAccount().emailAddress;
			await createAccountViaUi(page, account);
			const before = await inspectRegistrationBoundary(
				account.emailAddress,
			);
			if (origin === 'overview') {
				await seedDateTimeSlots([
					{
						id: 'recovery-ui-slot',
						programYear: TEST_PROGRAM_YEAR,
						dateTime: testSlotDate(TEST_PROGRAM_YEAR, 7, 16),
						maxSlots: 10,
						slotsReserved: 0,
						enabled: true,
					},
				]);
				await addChildViaUi(page, defaultTestChild());
				await selectAppointmentViaUi(page, 'recovery-ui-slot');
				await page.goto('/pre-registration/overview#review');
				await page.locator('#reviewAndSubmitButton').click();
				await page
					.getByRole('button', { name: 'Update email', exact: true })
					.click();
			} else {
				await page.goto('/pre-registration/profile');
				await page
					.locator('details')
					.filter({
						has: page.locator(
							'input[formControlName="emailAddress"]',
						),
					})
					.locator('summary')
					.click();
			}
			const requests: unknown[] = [];
			const invalidatedSession = page.waitForResponse(
				(response) =>
					response.url().includes('accounts:lookup') &&
					response.status() === 400,
			);
			await page.route('**/updateEmailAddress', async (route) => {
				requests.push(route.request().postDataJSON().data);
				if (requests.length === 1) {
					// Let the real callable commit after the token's issuance second.
					await new Promise((resolve) => setTimeout(resolve, 1_100));
					const response = await route.fetch();
					expect(response.ok()).toBe(true);
					expect(await response.json()).toMatchObject({
						result: true,
					});
					await route.abort('failed');
				} else await route.continue();
			});
			await page
				.locator('input[formControlName="emailAddress"]')
				.fill(target);
			await page
				.locator('input[formControlName="password"]')
				.fill(account.password);
			await page
				.locator(origin === 'overview' ? 'app-submit-card' : 'details')
				.filter({
					has: page.locator(
						'input[formControlName="emailAddress"]',
					),
				})
				.getByRole('button', {
					name: origin === 'overview' ? 'Save email' : 'Save Changes',
					exact: true,
				})
				.click();
			expect(await (await invalidatedSession).json()).toMatchObject({
				error: { message: 'TOKEN_EXPIRED' },
			});
			await expect(page).toHaveURL(/\/pre-registration\/profile$/, {
				timeout: 30_000,
			});
			const panel = page
				.locator('details')
				.filter({
					has: page.locator(
						'input[formControlName="emailAddress"]',
					),
				});
			await expect(panel).toHaveAttribute('open', '');
			await expect(
				panel.locator(
					'input[formControlName="emailAddress"]',
				),
			).toHaveValue(target);
			await expect(
				panel.locator('input[formControlName="password"]'),
			).toHaveValue('');
			const alert = page.locator('shop-alert > dialog[open]');
			if (origin === 'profile') await expect(alert).toBeVisible();
			if (await alert.isVisible())
				await alert
					.getByRole('button', { name: 'Ok', exact: true })
					.click();
			await panel
				.locator('input[formControlName="password"]')
				.fill(account.password);
			await panel
				.getByRole('button', { name: 'Save Changes', exact: true })
				.click();
			await expect(page.locator('shop-alert > dialog[open]')).toContainText(
				'Your email address was updated',
			);
			expect(requests).toHaveLength(2);
			expect(requests[1]).toEqual(requests[0]);
			const after = await inspectRegistrationBoundary(target);
			expect(after.uid).toBe(before.uid);
			expect(after.registration.emailAddress).toBe(target);
		});
	}

	test('PROFILE-004 changes the password and accepts the new credential', async ({
		page,
	}) => {
		const account = randomAccount();
		const newPassword = `${account.password}Changed`;
		await createAccountViaUi(page, account);
		await page.goto('/pre-registration/profile');
		const passwordPanel = page
			.locator('details')
			.filter({ has: page.locator('input[formControlName="oldPassword"]') });
		await passwordPanel.locator('summary').click();

		await page
			.locator('input[formControlName="oldPassword"]')
			.fill(account.password);
		await page
			.locator('input[formControlName="newPassword"]')
			.fill(newPassword);
		const newPasswordField = passwordPanel.locator('shop-field:has(input[formControlName="newPassword"])');
		await newPasswordField.getByRole('button', { name: 'Show password', exact: true }).click();
		await expect(newPasswordField.locator('input')).toHaveAttribute('type', 'text');
		await expect(newPasswordField.locator('input')).toHaveValue(newPassword);
		await newPasswordField.getByRole('button', { name: 'Hide password', exact: true }).click();
		await expect(newPasswordField.locator('input')).toHaveAttribute('type', 'password');
		await expect(passwordPanel.locator('input')).toHaveCount(2);
		await passwordPanel
			.getByRole('button', { name: 'Save Changes', exact: true })
			.click();

		const alert = page.locator('shop-alert > dialog[open]');
		await expect(alert).toContainText('Password Changed', {
			timeout: 15000,
		});
		await alert.getByRole('button', { name: 'Ok', exact: true }).click();
		await expect(page).toHaveURL(/\/pre-registration\/profile$/);

		await signOutViaUi(page);
		await expectSignInToBeRejected(page, account);
		await signInViaUi(page, {
			emailAddress: account.emailAddress,
			password: newPassword,
		});
		await expect(page).toHaveURL(/\/pre-registration\/overview$/);
	});
});
