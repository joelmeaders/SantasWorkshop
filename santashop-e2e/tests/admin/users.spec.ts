import { test, expect } from '../../fixtures/test-fixtures';
import {
	defaultOwnerAccount,
	fillAdminSignInForm,
	signInAdminViaUi,
} from '../../fixtures/admin-helpers';

test.describe('admin staff user management', () => {
	test.beforeEach(async ({ clearData, seedPublicParams, seedAdminUser }) => {
		await clearData();
		await seedPublicParams({});
		await seedAdminUser(defaultOwnerAccount());
	});

	test('USER-001 creates a check-in staff account from the user manager', async ({
		page,
	}) => {
		await signInAdminViaUi(page, defaultOwnerAccount());
		await page.goto('/admin/users');
		await expect(
			page.getByText(
				'No staff accounts yet. Select Add user to create one.',
			),
		).toBeVisible({ timeout: 15000 });

		const otherView = await page.context().newPage();
		await otherView.goto('/admin/users');
		await expect(
			otherView.getByText('No staff accounts yet.', {
				exact: false,
			}),
		).toBeVisible();

		await page.getByTitle('Add user').click();
		const modal = page.locator('shop-modal:not(.popover) > dialog[open]');
		await expect(modal).toBeVisible();
		await expect(
			modal.getByText('New User', { exact: true }),
		).toBeVisible();

		await modal
			.locator('input[formControlName="emailAddress"]')
			.fill('operator-e2e@test.com');
		await modal
			.locator('input[formControlName="displayName"]')
			.fill('E2E Operator');
		await modal
			.locator('input[formControlName="password"]')
			.fill('Test1234!');

		await modal.locator('shop-select[formControlName="roles"] button.select-trigger').click();
		const roleAlert = page.locator('dialog.choice-dialog[open]');
		await expect(roleAlert).toBeVisible();
		await roleAlert.getByText('Check-In', { exact: true }).click();
		await roleAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();

		await modal
			.getByRole('button', { name: 'Create user', exact: true })
			.click();
		const resultAlert = page.locator('shop-alert > dialog[open]');
		await expect(resultAlert).toContainText('User created.', {
			timeout: 15000,
		});
		await resultAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();

		await expect(page.locator('.shop-item')).toContainText('E2E Operator', {
			timeout: 15000,
		});
		await expect(page.locator('.shop-item')).toContainText('Check-In');
		await expect(
			otherView.getByText('E2E Operator', { exact: true }),
		).toHaveCount(0);
		await otherView
			.getByRole('button', { name: 'Refresh users', exact: true })
			.click();
		await expect(
			otherView.getByText('E2E Operator', { exact: true }),
		).toBeVisible();
		await otherView.close();
	});

	test('USER-002 edits a permitted staff role, disables the account, and removes it', async ({
		page,
	}) => {
		await signInAdminViaUi(page, defaultOwnerAccount());
		await page.goto('/admin/users');
		await page.getByTitle('Add user').click();
		const createModal = page.locator('shop-modal:not(.popover) > dialog[open]');
		await createModal
			.locator('input[formControlName="emailAddress"]')
			.fill('managed-staff-e2e@test.com');
		await createModal
			.locator('input[formControlName="displayName"]')
			.fill('Managed Staff');
		await createModal
			.locator('input[formControlName="password"]')
			.fill('Test1234!');
		await createModal
			.locator('shop-select[formControlName="roles"] button.select-trigger').click();
		const createRoleAlert = page.locator('dialog.choice-dialog[open]');
		await createRoleAlert.getByText('Check-In', { exact: true }).click();
		await createRoleAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await createModal
			.getByRole('button', { name: 'Create user', exact: true })
			.click();
		const createdAlert = page.locator('shop-alert > dialog[open]');
		await expect(createdAlert).toContainText('User created.', {
			timeout: 15000,
		});
		await createdAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();

		const accountItem = page.locator('.shop-item').filter({
			hasText: 'managed-staff-e2e@test.com',
		});
		await expect(accountItem).toContainText('Check-In');
		await accountItem.getByTitle('Edit user').click();
		const modal = page.locator('shop-modal:not(.popover) > dialog[open]');
		const roles = modal.getByRole('button', { name: /Roles.*Check-In/ });
		await roles.click();
		const roleAlert = page.getByRole('dialog', { name: 'Roles' });
		const administrator = roleAlert.getByRole('checkbox', { name: 'Administrator' });
		await administrator.check();
		await administrator.press('Enter');
		await expect(roleAlert).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(roles).toBeFocused();
		await expect(roles).not.toContainText('Administrator');
		await roles.click();
		await expect(administrator).not.toBeChecked();
		await administrator.check();
		await roleAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await modal.locator('.shop-toggle[formControlName="disabled"]').click();
		await modal
			.getByRole('button', { name: 'Save changes', exact: true })
			.click();

		const savedAlert = page.locator('shop-alert > dialog[open]');
		await expect(savedAlert).toContainText('Changes saved.', {
			timeout: 15000,
		});
		await savedAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await expect(accountItem).toContainText('Administrator');
		await expect(accountItem).toContainText('Disabled');

		await accountItem.getByTitle('Delete user').click();
		const deleteAlert = page.locator('shop-alert > dialog[open]');
		await deleteAlert
			.getByRole('button', { name: 'Delete', exact: true })
			.click();
		const deletedAlert = page.locator('shop-alert > dialog[open]');
		await expect(deletedAlert).toContainText('User deleted.', {
			timeout: 15000,
		});
		await deletedAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await expect(
			page
				.locator('.shop-item')
				.filter({ hasText: 'managed-staff-e2e@test.com' }),
		).toHaveCount(0);
	});

	test('USER-003 resets a staff password and accepts the replacement credential', async ({
		page,
	}) => {
		const emailAddress = 'password-reset-staff-e2e@test.com';
		const originalPassword = 'Test1234!';
		const replacementPassword = 'Changed1234!';
		await signInAdminViaUi(page, defaultOwnerAccount());
		await page.goto('/admin/users');
		await page.getByTitle('Add user').click();
		const createModal = page.locator('shop-modal:not(.popover) > dialog[open]');
		await createModal
			.locator('input[formControlName="emailAddress"]')
			.fill(emailAddress);
		await createModal
			.locator('input[formControlName="displayName"]')
			.fill('Password Reset Staff');
		await createModal
			.locator('input[formControlName="password"]')
			.fill(originalPassword);
		await createModal
			.locator('shop-select[formControlName="roles"] button.select-trigger').click();
		const roleAlert = page.locator('dialog.choice-dialog[open]');
		await roleAlert.getByText('Check-In', { exact: true }).click();
		await roleAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();
		await createModal
			.getByRole('button', { name: 'Create user', exact: true })
			.click();
		const createdAlert = page.locator('shop-alert > dialog[open]');
		await expect(createdAlert).toContainText('User created.', {
			timeout: 15000,
		});
		await createdAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();

		const accountItem = page
			.locator('.shop-item')
			.filter({ hasText: emailAddress });
		await accountItem.getByTitle('Reset password').click();
		const resetAlert = page
			.locator('shop-alert > dialog[open]')
			.filter({ hasText: 'Reset Password' });
		await expect(resetAlert).toContainText('Reset Password');
		await resetAlert.locator('input').fill(replacementPassword);
		await resetAlert
			.getByRole('button', { name: 'Save', exact: true })
			.click();
		const resultAlert = page
			.locator('shop-alert > dialog[open]')
			.filter({ hasText: 'Password updated.' });
		await expect(resultAlert).toContainText('Password updated.', {
			timeout: 15000,
		});
		await resultAlert
			.getByRole('button', { name: 'OK', exact: true })
			.click();

		await page.goto('/admin/landing');
		await page.locator('#adminSignOutButton').click();
		await expect(page).toHaveURL(/\/$/, { timeout: 30000 });
		await fillAdminSignInForm(page, {
			emailAddress,
			password: replacementPassword,
		});
		await page.locator('#adminSignInButton').click();
		await expect(page).toHaveURL(/\/admin\/landing$/, { timeout: 30000 });
		await expect(page.locator('#checkInNav')).toBeVisible();
		await expect(page.locator('#scheduleEditorNav')).toHaveCount(0);
	});
});
