import { test, expect } from '../../fixtures/test-fixtures';
import {
	defaultOwnerAccount,
	fillInput,
	signInAdminViaUi,
} from '../../fixtures/admin-helpers';

test.describe('owner protected operations', () => {
	test.beforeEach(async ({ clearData, seedPublicParams, seedAdminUser }) => {
		await clearData();
		await seedPublicParams({});
		await seedAdminUser(defaultOwnerAccount());
	});

	test('OWNER-003 previews safe owner operations and enforces the seasonal statistics window', async ({
		page,
	}) => {
		await signInAdminViaUi(page, defaultOwnerAccount());
		await page.goto('/admin/owner-operations');

		const operations = [
			'Queue reminder emails',
			'Export marketing emails',
			'Export registered emails',
			'Repair check-in flags',
			'Rebuild check-in statistics',
		];

		for (const operation of operations) {
			await page
				.locator('shop-select[formControlName="operation"] button.select-trigger').click();
			const alert = page.locator('dialog.choice-dialog[open]').last();
			await expect(alert).toBeVisible();
			await alert
				.getByRole('radio', { name: operation, exact: true })
				.click();
			await alert
				.getByRole('button', { name: 'OK', exact: true })
				.click();
			await expect(alert).toBeHidden();
			await page.locator('#ownerOperationPreview').click();
			const shopDate = new Intl.DateTimeFormat('en-US', {
				timeZone: 'America/Denver',
				month: '2-digit',
				day: '2-digit',
			}).format(new Date());
			if (
				operation === 'Rebuild check-in statistics' &&
				shopDate > '10/15'
			) {
				await expect(page.getByRole('alert')).toContainText(
					'This operation is available only from January 1 through October 15.',
					{ timeout: 15000 },
				);
				await expect(page.locator('#previewHeading')).toHaveCount(0);
				continue;
			}
			await expect(page.locator('#previewHeading')).toBeVisible({
				timeout: 15000,
			});
			await expect(
				page.getByText('Preview ready.', { exact: false }),
			).toBeVisible();
			await expect(page.locator('code')).toContainText(
				operation.toUpperCase().split(' ').slice(0, 1)[0],
			);
		}
	});

	test('OWNER-002 starts the safe repair operation after exact confirmation and shows completion', async ({
		page,
	}) => {
		const owner = defaultOwnerAccount();
		await signInAdminViaUi(page, owner);
		await page.goto('/admin/owner-operations');
		await page.locator('shop-select[formControlName="operation"] button.select-trigger').click();
		const operationPicker = page.locator('dialog.choice-dialog[open]').last();
		await expect(operationPicker).toBeVisible();
		await operationPicker
			.getByRole('radio', { name: 'Repair check-in flags', exact: true })
			.click();
		await operationPicker
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await expect(operationPicker).toBeHidden();
		await page.locator('#ownerOperationPreview').click();
		await expect(page.locator('#previewHeading')).toBeVisible({
			timeout: 15000,
		});

		const phrase = await page.locator('code').innerText();
		await fillInput(
			page,
			'input[formControlName="password"]',
			owner.password,
		);
		await fillInput(
			page,
			'input[formControlName="confirmationPhrase"]',
			phrase,
		);
		await page.locator('#ownerOperationStart').click();
		await expect(
			page.locator('.shop-spinner[aria-label="Operation in progress"]'),
		).toBeVisible();
		await expect(
			page.getByText('Status: Completed', { exact: true }),
		).toBeVisible({
			timeout: 15000,
		});
		await expect(
			page.getByText('Stage: Completed', { exact: true }),
		).toBeVisible();
	});

	test('OWNER-004 rejects a mistyped confirmation phrase before any protected operation starts', async ({
		page,
	}) => {
		await signInAdminViaUi(page, defaultOwnerAccount());
		await page.goto('/admin/owner-operations');
		await page.locator('shop-select[formControlName="operation"] button.select-trigger').click();
		const alert = page.locator('dialog.choice-dialog[open]').last();
		await expect(alert).toBeVisible();
		await alert
			.getByRole('radio', { name: 'Repair check-in flags', exact: true })
			.click();
		await alert.getByRole('button', { name: 'OK', exact: true }).click();
		await expect(alert).toBeHidden();
		await page.locator('#ownerOperationPreview').click();
		await expect(page.locator('#previewHeading')).toBeVisible({
			timeout: 15000,
		});

		const phrase = await page.locator('code').innerText();
		await fillInput(
			page,
			'input[formControlName="password"]',
			defaultOwnerAccount().password,
		);
		await fillInput(
			page,
			'input[formControlName="confirmationPhrase"]',
			`${phrase}-wrong`,
		);
		await expect(page.locator('#ownerOperationStart')).toBeEnabled();
		await page.locator('#ownerOperationStart').click();
		await expect(page.getByRole('alert')).toContainText(
			'Confirmation phrase does not match',
			{
				timeout: 15000,
			},
		);
	});
});
