import { test, expect } from '../../fixtures/test-fixtures';
import {
	createAccountViaUi,
	randomAccount,
	signInViaUi,
	signOutViaUi,
} from '../../fixtures/account-helpers';

test('LANG-001 saves signup language and restores later changes in a fresh browser context', async ({
	page,
	browser,
	clearData,
	seedScenario,
}) => {
	await clearData();
	await seedScenario('create-account-enabled');
	const account = randomAccount();
	await page.goto('/sign-up');
	await page.locator('#languageToggle').click();
	await expect(page.locator('#languageToggle')).toHaveJSProperty(
		'checked',
		false,
	);
	await expect(page.locator('html')).toHaveAttribute('lang', 'es');
	await createAccountViaUi(page, account);
	await expect(page.getByRole('button', { name: 'Abrir el menú de cuenta y ayuda' })).toBeVisible();
	await signOutViaUi(page);

	const fresh = await browser.newContext({
		baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4100',
		locale: 'en-US',
	});
	try {
		const otherPage = await fresh.newPage();
		await signInViaUi(otherPage, account);
		await expect(otherPage.getByRole('banner').getByRole('img', { name: 'Logotipo con Santa Claus' })).toBeVisible();
		await otherPage.getByRole('button', { name: 'Agregar un niño' }).click();
		const editor = otherPage.getByRole('dialog', { name: 'Información del niño' });
		await expect(editor).toBeVisible();
		await otherPage.getByRole('button', { name: 'Cancelar', exact: true }).click();
		await expect(editor).toBeHidden();
		await otherPage.getByRole('button', { name: 'Abrir el menú de cuenta y ayuda' }).click();
		const toggle = otherPage.locator('shop-modal.popover #languageToggle');
		await expect(toggle).toHaveJSProperty('checked', false);
		await expect(otherPage.locator('html')).toHaveAttribute('lang', 'es');
		const saved = otherPage.waitForResponse(
			(response) =>
				response.url().includes('updatePreferredLanguage') &&
				response.request().method() === 'POST',
		);
		await toggle.click();
		expect((await saved).ok()).toBeTruthy();
		await expect(otherPage.locator('html')).toHaveAttribute('lang', 'en');
		await otherPage.locator('#signOutButton').click();
		await expect(otherPage.locator('#signInButton')).toBeVisible();
	} finally {
		await fresh.close();
	}
	// The first browser still has Spanish locally. The server preference must win.
	await signInViaUi(page, account);
	await expect(page.getByRole('button', { name: 'Open account and help menu' })).toBeVisible();
	await page.locator('#menuButton').click();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.locator('shop-modal.popover #languageToggle')).toHaveJSProperty(
		'checked',
		true,
	);
});
