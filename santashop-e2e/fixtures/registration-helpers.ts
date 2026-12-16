import { expect, type Locator, type Page } from '@playwright/test';

export interface TestChild {
	firstName: string;
	lastName: string;
	dateOfBirth: string;
	toyType: 'boys' | 'girls' | 'infants';
}

export const defaultTestChild = (
	overrides: Partial<TestChild> = {},
): TestChild => ({
	firstName: 'Rudolph',
	lastName: 'Tester',
	dateOfBirth: '2018-06-15',
	toyType: 'boys',
	...overrides,
});

const childForm = (page: Page): Locator =>
	page.locator('dialog.shop-modal[open] form');

export const addChildViaUi = async (
	page: Page,
	child: TestChild,
): Promise<void> => {
	await page.goto('/pre-registration/overview#children');
	await page.locator('app-children-card [data-open-add-child]').click();
	const form = childForm(page);
	await expect(form).toBeVisible({ timeout: 15000 });
	await fillInput(
		form.locator('input[formControlName="firstName"]'),
		child.firstName,
	);
	await fillInput(
		form.locator('input[formControlName="lastName"]'),
		child.lastName,
	);
	await fillInput(
		form.locator('input[formControlName="dateOfBirth"]'),
		child.dateOfBirth,
	);

	if (child.toyType === 'infants') {
		await expect(form.locator('.shop-radio-group')).toHaveCount(0);
	} else {
		const toyType = form.locator(`.shop-radio[value="${child.toyType}"]`);
		await expect(toyType).toBeVisible({ timeout: 10000 });
		await toyType.click();
	}

	const saveButton = form.locator('button[type="submit"]');
	await expect(saveButton).toBeEnabled({
		timeout: 15000,
	});
	await saveButton.click();
	const anotherChildAlert = page.locator('shop-alert > dialog[open]');
	await expect(anotherChildAlert).toBeVisible({ timeout: 10000 });
	await anotherChildAlert.locator('button[data-role="cancel"]').click();
	await expect(anotherChildAlert).toBeHidden({ timeout: 10000 });
	await expect(
		page.getByText(`${child.firstName} ${child.lastName}`, { exact: true }),
	).toBeVisible({ timeout: 15000 });
};

export const editChildFirstNameViaUi = async (
	page: Page,
	currentName: string,
	newFirstName: string,
): Promise<void> => {
	const childRow = page
		.locator('app-children-card .shop-item')
		.filter({ hasText: currentName })
		.first();
	await expect(childRow).toBeVisible({ timeout: 10000 });
	await childRow.click();
	const form = childForm(page);
	await expect(form.locator('input[formControlName="firstName"]')).toBeVisible({
		timeout: 15000,
	});
	await fillInput(
		form.locator('input[formControlName="firstName"]'),
		newFirstName,
	);
	await form.locator('button[type="submit"]').click();
	await expect(
		page.getByText(`${newFirstName} ${currentName.split(' ').slice(1).join(' ')}`, {
			exact: true,
		}),
	).toBeVisible({ timeout: 15000 });
};

export const removeChildViaUi = async (
	page: Page,
	childName: string,
): Promise<void> => {
	const childRow = page
		.locator('app-children-card .shop-item')
		.filter({ hasText: childName })
		.first();
	await expect(childRow).toBeVisible({ timeout: 10000 });
	await childRow.click();
	const form = childForm(page);
	await expect(form).toBeVisible({ timeout: 15000 });
	await form.locator('[data-delete-child]').click();
	const alert = page.locator('shop-alert > dialog[open]');
	if (await alert.count()) {
		await expect(alert).toBeVisible({ timeout: 10000 });
		await alert.locator('button[data-role="destructive"]').click();
	}
	await expect(childRow).toHaveCount(0, { timeout: 15000 });
};

/**
 * Selects a current-availability appointment in the progressive overview.
 */
export const selectAppointmentViaUi = async (
	page: Page,
	slotId: string,
): Promise<void> => {
	await page.goto('/pre-registration/overview#appointment');
	const schedule = page.locator('app-schedule-card');
	await expect(schedule).toBeVisible({ timeout: 15000 });

	const explicitSlot = schedule.locator(`[data-select-slot-id="${slotId}"]`);
	await expect(
		explicitSlot,
		`Expected appointment "${slotId}" to be available.`,
	).toHaveCount(1, { timeout: 15000 });
	const dateAccordion = explicitSlot.locator('xpath=ancestor::details');
	await dateAccordion.locator('summary').click();
	await expect(explicitSlot).toBeVisible({ timeout: 15000 });
	await explicitSlot.click();

	await expect(schedule.locator('.shop-badge')).toBeVisible({ timeout: 15000 });
	await page.reload();
	await expect(page.locator('app-schedule-card .shop-badge')).toBeVisible({
		timeout: 15000,
	});
};

export const submitRegistrationViaUi = async (page: Page): Promise<void> => {
	await page.goto('/pre-registration/overview#review');
	const submitCard = page.locator('app-submit-card');
	await expect(submitCard).toBeVisible({ timeout: 15000 });
	const completionAction = page.locator('#reviewAndSubmitButton');
	const reviewButton = submitCard.getByRole('button', {
		name: /review registration|revisar registro/i,
	});
	if (await completionAction.isVisible()) {
		await completionAction.click();
	} else if (await reviewButton.count()) {
		await reviewButton.click();
	}

	const submitButton = page.locator('#completeRegistrationButton');
	await expect(submitButton).toBeEnabled({
		timeout: 15000,
	});
	await submitButton.click();
	await page.waitForURL('**/pre-registration/confirmation', {
		timeout: 45000,
	});
	await expect(page.locator('#registrationQrCode')).toBeVisible({
		timeout: 15000,
	});
};

export const fillInput = async (
	input: Locator,
	value: string,
): Promise<void> => {
	await expect(input).toBeVisible({ timeout: 15000 });
	await input.fill(value);
	await expect(input).toHaveValue(value, { timeout: 10000 });
	await input.blur();
};
