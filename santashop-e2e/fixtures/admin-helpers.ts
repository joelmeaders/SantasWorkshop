import { expect, type Page } from '@playwright/test';

import type { E2eAdminSeedUser, E2eSeedDateTimeSlot } from './test-fixtures';
import { E2E_PROGRAM_YEAR } from './season';

export const defaultAdminAccount = (
	overrides: Partial<E2eAdminSeedUser> = {},
): E2eAdminSeedUser => ({
	uid: 'admin-e2e-user',
	emailAddress: 'admin-e2e@test.com',
	password: 'Test1234!',
	roles: ['admin', 'checkin'],
	...overrides,
});

export const defaultOwnerAccount = (
	overrides: Partial<E2eAdminSeedUser> = {},
): E2eAdminSeedUser =>
	defaultAdminAccount({
		uid: 'owner-e2e-user',
		emailAddress: 'owner-e2e@test.com',
		owner: true,
		...overrides,
	});

export const fillAdminSignInForm = async (
	page: Page,
	account: Pick<E2eAdminSeedUser, 'emailAddress' | 'password'>,
): Promise<void> => {
	await expect(page.locator('#adminSignInEmail')).toBeVisible({
		timeout: 15000,
	});
	await fillInput(page, '#adminSignInEmail', account.emailAddress);
	await fillInput(page, '#adminSignInPassword', account.password);
};

export const signInAdminViaUi = async (
	page: Page,
	account: Pick<E2eAdminSeedUser, 'emailAddress' | 'password'>,
): Promise<void> => {
	await page.goto('/');
	await fillAdminSignInForm(page, account);
	await expect(page.locator('#adminSignInButton')).toBeEnabled({ timeout: 15000 });
	await page.click('#adminSignInButton');
	await page.waitForURL('**/admin/landing', { timeout: 30000 });
	await expect(page.locator('#scheduleEditorNav')).toBeVisible({
		timeout: 15000,
	});
};

export const navigateToScheduleEditorViaLanding = async (
	page: Page,
): Promise<void> => {
	await expect(page.locator('#scheduleEditorNav')).toBeVisible({
		timeout: 15000,
	});
	await Promise.all([
		page.waitForURL('**/admin/schedule-editor', { timeout: 30000 }),
		page.click('#scheduleEditorNav'),
	]);
	await expect(page.locator('.schedule-editor')).toBeVisible({
		timeout: 15000,
	});
};

export const fillInput = async (
	page: Page,
	selector: string,
	value: string,
): Promise<void> => {
	const input = page.locator(selector);
	await expect(input).toBeVisible({ timeout: 15000 });
	await input.fill(value);
	await expect(input).toHaveValue(value, { timeout: 10000 });
	await input.blur();
};

export const confirmAlertButton = async (
	page: Page,
	buttonText: string,
): Promise<void> => {
	const alert = page.locator('shop-alert > dialog[open]');
	await expect(alert).toBeVisible({ timeout: 10000 });
	const button = alert.getByRole('button', { name: buttonText });
	await expect(button).toBeVisible({ timeout: 10000 });
	await button.click();
};

export const scheduleSlot = (
	overrides: Partial<E2eSeedDateTimeSlot> & {
		id: string;
		dateTime: string;
	},
): E2eSeedDateTimeSlot => {
	const { id, dateTime, ...remainingOverrides } = overrides;

	return {
		id,
		programYear: E2E_PROGRAM_YEAR,
		dateTime,
		maxSlots: 10,
		slotsReserved: 0,
		enabled: true,
		...remainingOverrides,
	};
};
