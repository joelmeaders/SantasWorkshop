import { test, expect } from '../../../fixtures/test-fixtures';
import {
	clickIonCheckbox,
	defaultAdminAccount,
	fillIonicInput,
	navigateToScheduleEditorViaLanding,
	scheduleSlot,
	signInAdminViaUi,
} from '../../../fixtures/admin-helpers';
import { e2eDate, e2eDateTime, e2eDateLabel } from '../../../fixtures/season';

test.describe('admin schedule editor - edit and bulk update', () => {
	test.beforeEach(
		async ({
			clearData,
			seedPublicParams,
			seedAdminUser,
			seedDateTimeSlots,
		}) => {
			await clearData();
			await seedPublicParams({});
			await seedAdminUser(defaultAdminAccount());
			await seedDateTimeSlots([
				scheduleSlot({
					id: 'slot-1',
					dateTime: e2eDateTime(12, 12, 10),
				}),
				scheduleSlot({
					id: 'slot-2',
					dateTime: e2eDateTime(12, 12, 11),
				}),
			]);
		},
	);

	test('should apply an inline capacity edit to all selected rows', async ({
		page,
	}) => {
		// Arrange
		const adminAccount = defaultAdminAccount();

		// Act
		await signInAdminViaUi(page, adminAccount);
		await navigateToScheduleEditorViaLanding(page);
		await clickIonCheckbox(page, '#selectSchedule-slot-1');
		await clickIonCheckbox(page, '#selectSchedule-slot-2');
		const toggle = page.locator('#selectAllSchedulesButton');
		await expect(toggle).toContainText('Clear all');
		await toggle.getByRole('button').press('Space');
		await expect(toggle).toContainText('Select all');
		await toggle.getByRole('button').press('Enter');
		await expect(toggle).toContainText('Clear all');
		await page
			.locator('#scheduleRow-slot-1 .slot-editor > summary')
			.click();
		await fillIonicInput(page, '#slotCapacity-slot-1', '12');

		// Assert
		await expect(page.locator('#scheduleEditorStatus')).toContainText(
			'Updated capacity on 2 schedules.',
		);
		await expect(page.locator('#scheduleRow-slot-1')).toContainText(
			'Reserved 0 of 12',
		);
		await expect(page.locator('#scheduleRow-slot-2')).toContainText(
			'Reserved 0 of 12',
		);
	});

	test('SCHED-002 rejects a non-integral bulk capacity', async ({ page }) => {
		// Arrange
		const adminAccount = defaultAdminAccount();

		// Act
		await signInAdminViaUi(page, adminAccount);
		await navigateToScheduleEditorViaLanding(page);
		await clickIonCheckbox(page, '#selectSchedule-slot-1');
		await fillIonicInput(page, '#bulkEditCapacity', '1.5');
		await page.click('#applyBulkEditButton');

		// Assert
		const alert = page.locator('ion-alert');
		await expect(alert).toBeVisible();
		await expect(alert).toContainText('Invalid capacity');
		await expect(alert).toContainText(
			'Capacity must be a whole number zero or greater.',
		);
		await alert.getByRole('button', { name: 'OK' }).click();
		await expect(page.locator('#scheduleRow-slot-1')).toContainText(
			'Reserved 0 of 10',
		);
	});

	test('should save an edited schedule date as a time-slot update', async ({
		page,
	}) => {
		// Arrange
		const adminAccount = defaultAdminAccount();

		// Act
		await signInAdminViaUi(page, adminAccount);
		await navigateToScheduleEditorViaLanding(page);
		await page
			.locator('#scheduleRow-slot-1 .slot-editor > summary')
			.click();
		await fillIonicInput(page, '#slotDate-slot-1', e2eDate(12, 13));
		await page.click('#saveTimeSlot-slot-1');

		// Assert
		await expect(page.locator('#scheduleEditorStatus')).toContainText(
			'Updated schedule time slot.',
		);
		await expect(
			page.getByText(e2eDateLabel(e2eDateTime(12, 13, 10), 'long'), {
				exact: false,
			}),
		).toBeVisible();
		await expect(page.locator('#scheduleRow-slot-1')).toContainText(
			'3:00 AM – 4:00 AM',
		);
	});
});
