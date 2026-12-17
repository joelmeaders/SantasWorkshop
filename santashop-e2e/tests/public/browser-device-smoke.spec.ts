import { test, expect } from '../../fixtures/test-fixtures';
import { fillInput } from '../../fixtures/account-helpers';

test.describe('public browser and device compatibility', () => {
	test.beforeEach(async ({ clearData, seedScenario }) => {
		await clearData();
		await seedScenario('create-account-enabled');
	});

	test('BROWSER-PUB-001 keeps account entry usable without horizontal overflow', async ({
		page,
	}) => {
		await page.goto('/');
		await page.locator('#createAccountButton').click();
		await expect(page).toHaveURL(/\/sign-up$/);

		const firstNameSelector = '#firstName';
		const lastNameSelector = '#lastName';
		const firstName = page.locator(firstNameSelector);
		const lastName = page.locator(lastNameSelector);
		await fillInput(page, firstNameSelector, 'Browser');
		await fillInput(page, lastNameSelector, 'Matrix');
		await expect(firstName).toHaveValue('Browser');
		await expect(lastName).toHaveValue('Matrix');
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						document.documentElement.scrollWidth <=
						window.innerWidth,
				),
			)
			.toBe(true);
	});
});
