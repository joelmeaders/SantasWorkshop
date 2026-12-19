import { test, expect } from '../../fixtures/test-fixtures';
import {
	defaultAdminAccount,
	fillAdminSignInForm,
} from '../../fixtures/admin-helpers';

test.describe('mobile staff preferences', () => {
	test.beforeEach(async ({ clearData, seedPublicParams, seedAdminUser }) => {
		await clearData();
		await seedPublicParams({});
		await seedAdminUser(defaultAdminAccount());
	});

	test('MOBILE-001 retains sign-in and search values across language changes and restores appearance', async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 720 });
		await page.emulateMedia({ colorScheme: 'light' });
		await page.goto('/');
		await fillAdminSignInForm(page, defaultAdminAccount());
		await expect
			.poll(
				async () =>
					(await page.locator('admin-header').boundingBox())
						?.height ?? 999,
			)
			.toBeLessThanOrEqual(60);
		await page
			.getByRole('button', { name: 'EN / ES: Language', exact: true })
			.click();
		await page
			.getByRole('button', { name: 'Español', exact: true })
			.click();
		await expect(page.locator('html')).toHaveAttribute('lang', 'es');
		await expect(
			page.locator('#adminSignInEmail'),
		).toHaveValue(defaultAdminAccount().emailAddress);
		await expect(
			page.locator('#adminSignInPassword'),
		).toHaveValue(defaultAdminAccount().password);
		await page
			.getByRole('combobox', { name: 'Apariencia', exact: true })
			.selectOption('dark');
		await page
			.locator('dialog.preferences-dialog')
			.getByRole('button', { name: 'Aceptar', exact: true })
			.click();
		await expect(
			page.locator('dialog.preferences-dialog'),
		).toHaveCount(0);
		await page.locator('#adminSignInButton').click();
		await expect(page).toHaveURL(/\/admin\/landing$/);
		await expect(page.locator('html')).toHaveAttribute(
			'data-admin-theme',
			'dark',
		);
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('lang', 'es');
		await expect(page.locator('html')).toHaveAttribute(
			'data-admin-theme',
			'dark',
		);
		await page.locator('#searchNav').click();
		const search = page.locator('admin-search');
		const lastName = search.locator(
			'input[formControlName="lastName"]',
		);
		await lastName.fill('Muñoz');
		await search
			.locator(
				'input[formControlName="zipCode"]',
			)
			.fill('01234');
		await search
			.getByRole('button', { name: 'EN / ES: Idioma', exact: true })
			.click();
		await page
			.getByRole('button', { name: 'English', exact: true })
			.click();
		await page
			.locator('dialog.preferences-dialog')
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await expect(
			page.locator('dialog.preferences-dialog'),
		).toHaveCount(0);
		await expect(lastName).toHaveValue('Muñoz');
		await expect(
			search.locator(
				'input[formControlName="zipCode"]',
			),
		).toHaveValue('01234');
		await search
			.getByRole('button', { name: 'Email Address', exact: true })
			.click();
		await search
			.locator(
				'input[formControlName="emailAddress"]',
			)
			.fill('qa@example.test');
		await search
			.getByRole('button', { name: 'Name & Zip Code', exact: true })
			.click();
		await expect(lastName).toHaveValue('Muñoz');
		await search
			.getByRole('button', { name: 'EN / ES: Language', exact: true })
			.click();
		await page
			.getByRole('combobox', { name: 'Appearance', exact: true })
			.selectOption('system');
		await expect(page.locator('html')).toHaveAttribute(
			'data-admin-theme',
			'light',
		);
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(page.locator('html')).toHaveAttribute(
			'data-admin-theme',
			'dark',
		);
		await page
			.locator('dialog.preferences-dialog')
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await expect(
			page.locator('dialog.preferences-dialog'),
		).toHaveCount(0);
		await expect(page.locator('.shop-footer')).toBeVisible();
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						document.documentElement.scrollWidth <=
						window.innerWidth,
				),
			)
			.toBe(true);
		await page.goto('/admin/checkin/scan');
		await expect(page.locator('#manualCheckInCodeButton')).toBeVisible();
		await expect(page.locator('.camera-view video')).toHaveCount(0);
		await expect(page.locator('.shop-footer')).toBeVisible();
		await page
			.locator('.shop-footer')
			.getByText('Search', { exact: true })
			.click();
		await expect(page).toHaveURL(/\/admin\/search$/);
		await page.goto('/admin/pre-registration');
		await expect
			.poll(() =>
				page
					.locator('.shop-item:has(> shop-field)')
					.first()
					.evaluate((e) =>
						getComputedStyle(e).borderBottomWidth,
					),
			)
			.toBe('0px');
		await page.goto('/admin/stats/registration');
		await expect(page.locator('.shop-footer')).toBeVisible();
		await page.setViewportSize({ width: 1440, height: 900 });
		await expect(page.locator('.shop-footer')).toBeVisible();
		await page.locator('#checkInTab').click();
		await expect(page).toHaveURL(/\/admin\/checkin\/scan$/);
		await expect(page.locator('.camera-view video')).toHaveCount(0);
	});
});
