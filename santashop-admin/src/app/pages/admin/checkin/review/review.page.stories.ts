import { AlertController, ModalController } from '@santashop/core/ui';
import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	adminStoryDecorators,
	demoRegistration,
	getAdminStoryFixtures,
} from '../../../../../../../.storybook/admin/admin-story.providers';
import { ReviewPage } from './review.page';

const meta = {
	title: 'Admin/Check-In/Review',
	component: ReviewPage,
	decorators: adminStoryDecorators(),
	parameters: {
		docs: {
			description: {
				component:
					'Production review step with guardian details, appointment details, child management, cancellation, and the final check-in control.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText(/Elena Rivera/)).toBeVisible();
		await expect(canvas.getByText('Ava Rivera')).toBeVisible();
		const fixtures = getAdminStoryFixtures(canvasElement);
		const family = {
			...demoRegistration,
			firstName: 'Jordan',
			lastName: 'Nguyen',
			emailAddress: 'jordan.nguyen@example.test',
		};
		fixtures.registration$.next(family);
		await expect(await canvas.findByText(/Jordan Nguyen/)).toBeVisible();
		await waitFor(() =>
			expect(canvas.queryByText(/Elena Rivera/)).not.toBeInTheDocument(),
		);
		const body = within(canvasElement.ownerDocument.body);
		const row = canvas.getByRole('button', { name: /Ava Rivera/ });
		row.focus();
		await userEvent.keyboard('{Enter}{Tab}{Enter}');
		const editor = within(await body.findByRole('dialog', { name: 'Add/Edit Child' }));
		await userEvent.type(editor.getByDisplayValue('Ava'), 'na');
		await userEvent.click(editor.getByRole('button', { name: 'Save Child' }));
		await expect(await canvas.findByText('Avana Rivera')).toBeVisible();
		expect(canvas.getByRole('button', { name: 'Edit' })).toHaveFocus();
		await userEvent.keyboard('{Tab}{Enter}');
		const confirm = within(await body.findByRole('alertdialog', { name: 'Are you sure?' }));
		await userEvent.click(confirm.getByRole('button', { name: 'OK' }));
		await waitFor(() => expect(canvas.queryByText('Avana Rivera')).not.toBeInTheDocument());
		expect(canvas.getByRole('button', { name: 'Add Child' })).toHaveFocus();
		expect(canvas.getByText('Mateo Rivera')).toBeVisible();
		fixtures.registration$.next(family);
		await expect(await canvas.findByText('Ava Rivera')).toBeVisible();
		await userEvent.click(canvas.getByText('Add Child'));
		const add = within(await body.findByRole('dialog', { name: 'Add/Edit Child' }));
		await userEvent.click(add.getByRole('button', { name: 'Cancel' }));
		await waitFor(() => expect(body.queryByRole('dialog')).not.toBeInTheDocument());
		await expect(canvas.getByText('Yes, check in')).toBeVisible();
	},
} satisfies Meta<typeof ReviewPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EligibleFamily: Story = {
	decorators: [applicationConfig({ providers: [ModalController, AlertController] })],
};

export const CheckInClosed: Story = {
	decorators: adminStoryDecorators({ featureEnabled: false }),
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText(/Check-In is not available/),
		).toBeVisible();
		const confirmItem = canvas
			.getByText('Yes, check in')
			.closest('.shop-item');
		await expect((confirmItem as HTMLButtonElement).disabled).toBe(true);
	},
};

export const ShopperAccessInContext: Story = {
	name: 'Administrator Check-in Review',
	decorators: adminStoryDecorators({
		isAdmin: true,
		isOwner: false,
		registration: demoRegistration,
	}),
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText(/Elena Rivera/)).toBeVisible();
		await expect(canvas.getByText('Ava Rivera')).toBeVisible();
		await expect(
			canvas.queryByTestId('shopper-access-panel'),
		).not.toBeInTheDocument();
	},
};

export const CheckInOnlyReview: Story = {
	decorators: adminStoryDecorators({ isAdmin: false, isOwner: false }),
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(await canvas.findByText(/Elena Rivera/)).toBeVisible();
		await expect(canvas.getByText('Yes, check in')).toBeVisible();
		await expect(
			canvas.queryByTestId('shopper-access-panel'),
		).not.toBeInTheDocument();
	},
};
