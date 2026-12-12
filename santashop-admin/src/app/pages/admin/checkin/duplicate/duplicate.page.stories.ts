import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, within } from 'storybook/test';
import { adminStoryDecorators } from '../../../../../../../.storybook/admin/admin-story.providers';
import { DuplicatePage } from './duplicate.page';

const meta = {
	title: 'Admin/Check-In/Blocked Scan',
	component: DuplicatePage,
	parameters: {
		docs: {
			description: {
				component:
					'High-visibility blocked-scan state with the current attempt and original check-in timeline. It prevents ticket or coupon issuance.',
			},
		},
	},
} satisfies Meta<typeof DuplicatePage>;

export default meta;
type Story = StoryObj<typeof meta>;

const expectBlockedRegistration = async (
	canvasElement: HTMLElement,
	warning: string,
): Promise<void> => {
	const canvas = within(canvasElement);
	await expect(await canvas.findByRole('alert')).toHaveTextContent(warning);
	await expect(
		canvas.getByText('Do not issue tickets or coupons.'),
	).toBeVisible();
	const details = within(canvas.getByLabelText('Registration details'));
	await expect(
		details.getByText('Elena Rivera', { exact: true }),
	).toBeVisible();
	await expect(details.getByText('SW26A101', { exact: true })).toBeVisible();
	await expect(details.getByText('2', { exact: true })).toBeVisible();
	await expect(
		canvas.getByRole('list', { name: 'Blocked scan timeline' }),
	).toBeVisible();
};

export const SuspiciousDuplicate: Story = {
	decorators: adminStoryDecorators(),
	play: async ({ canvasElement }) =>
		expectBlockedRegistration(
			canvasElement,
			'This ticket was already used.',
		),
};

export const CanceledRegistration: Story = {
	decorators: adminStoryDecorators({ blockedScanDisposition: 'cancelled' }),
	play: async ({ canvasElement }) =>
		expectBlockedRegistration(canvasElement, 'Canceled registration code'),
};
