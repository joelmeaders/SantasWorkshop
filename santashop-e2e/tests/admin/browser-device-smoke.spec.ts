import {
	defaultAdminAccount,
	signInAdminViaUi,
} from '../../fixtures/admin-helpers';
import { test, expect } from '../../fixtures/test-fixtures';

test.describe('staff browser and device compatibility', () => {
	test.beforeEach(async ({ clearData }) => {
		await clearData();
	});

	test('BROWSER-ADMIN-001 keeps sign-in and manual scan entry usable when camera permission is denied', async ({
		page,
		seedAdminUser,
		seedPublicParams,
	}) => {
		await page.addInitScript(() => {
			Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
				configurable: true,
				value: async () => {
					document.documentElement.dataset[
						'cameraPermissionRequested'
					] = 'true';
					throw new DOMException(
						'Camera permission denied',
						'NotAllowedError',
					);
				},
			});
		});
		const account = defaultAdminAccount();
		await seedPublicParams({});
		await seedAdminUser(account);
		await signInAdminViaUi(page, account);

		const checkInNav = page.locator('#checkInNav');
		await expect
			.poll(
				() =>
					checkInNav.evaluate(
						(element) =>
							!element.hasAttribute('disabled') &&
							element.getAttribute('aria-disabled') !== 'true',
					),
				{ timeout: 30000 },
			)
			.toBe(true);
		await checkInNav.click();
		await expect(page).toHaveURL(/\/admin\/checkin(?:\/scan)?$/);
		await page.locator('#startCameraButton').click();
		await expect(page.locator('html')).toHaveAttribute(
			'data-camera-permission-requested',
			'true',
		);
		await expect(
			page.getByText(
				'Allow camera access to scan, or enter the code manually.',
			),
		).toBeVisible();
		await page.locator('#manualCheckInCodeButton').click();
		const alert = page.locator('ion-alert').last();
		await expect(alert).toBeVisible();
		await expect(alert.locator('input')).toBeEditable();
		await alert
			.getByRole('button', { name: 'Cancel', exact: true })
			.click();
		await expect(alert).toHaveCount(0);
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
