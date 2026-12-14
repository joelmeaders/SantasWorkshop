import type { Meta, StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	type CustomerStoryControls,
	createCustomerStoryControls,
	customerStoryDecorators,
	storyProfile,
} from '../../../../../../.storybook/registration/customer-story.helpers';
import { ProfilePage } from './profile.page';

let renderedUpdateControls: CustomerStoryControls | undefined;
const createAccountControls = (): CustomerStoryControls => {
	return createCustomerStoryControls();
};
const createUpdateControls = (): CustomerStoryControls => {
	const controls = createCustomerStoryControls();
	renderedUpdateControls = controls;
	return controls;
};

const meta = {
	title: 'Registration/Account/Profile',
	component: ProfilePage,
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'Signed-in settings for the customer profile, email address, and password.',
			},
		},
	},
} satisfies Meta<ProfilePage>;

export default meta;
type Story = StoryObj<ProfilePage>;

export const AccountSettings: Story = {
	decorators: customerStoryDecorators({ controls: createAccountControls }),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(
			canvas.getByRole('heading', { name: /my account/i }),
		).toBeVisible();
		expect(canvas.getByText(/jordan garcia/i)).toBeVisible();
		const emailSummary = canvas.getByText(/change email/i);
		await userEvent.click(emailSummary);
		const email = canvas.getByRole('textbox', { name: 'New Email' });
		const confirmation = canvas.getByLabelText<HTMLInputElement>(
			/^Password/,
			{ selector: 'input' },
		);
		expect(confirmation).toHaveAttribute('autocomplete', 'off');
		await userEvent.type(confirmation, 'current-pass');
		expect(confirmation).toHaveValue('current-pass');
		await userEvent.type(email, 'a');
		await waitFor(() => expect(confirmation).toHaveValue(''));
		email.blur();
		confirmation.form?.reset();
		expect(canvas.getByDisplayValue('80205')).toBeVisible();
		const passwordSummary = canvas.getByText(/change password/i);
		const passwordPanel = passwordSummary.closest('details');
		if (!passwordPanel) throw new Error('Missing password settings');
		await userEvent.click(passwordSummary);
		const fields = canvasElement.querySelectorAll('ion-input');
		for (const field of fields) {
			expect(
				getComputedStyle(field).getPropertyValue('--background').trim(),
			).toMatch(/^#(?:fff|ffffff)$/i);
		}
		const [current, newPassword] =
			passwordPanel.querySelectorAll('ion-input');
		const native = await newPassword.getInputElement();
		const save = within(passwordPanel)
			.getByText(/save changes/i)
			.closest('ion-button');
		await userEvent.type(await current.getInputElement(), 'current-pass');
		await userEvent.type(native, 'short');
		expect(save).toBeDisabled();
		await userEvent.type(native, '-pass-2026');
		await waitFor(() => expect(save).toBeEnabled());
		const field = native.closest<HTMLElement>('ion-input');
		if (!field) throw new Error('Missing new password field');
		const toggle = within(field);
		await userEvent.click(
			toggle.getByRole('button', { name: 'Show password' }),
		);
		await waitFor(() => expect(native).toHaveAttribute('type', 'text'));
		expect(native).toHaveValue('short-pass-2026');
		await userEvent.click(
			toggle.getByRole('button', { name: 'Hide password' }),
		);
		await waitFor(() => expect(native).toHaveAttribute('type', 'password'));
		await userEvent.clear(native);
		await userEvent.clear(await current.getInputElement());
		await userEvent.click(passwordSummary);
	},
};

export const ProfileDataUpdates: Story = {
	decorators: customerStoryDecorators({ controls: createUpdateControls }),
	play: async ({ canvasElement }) => {
		if (!renderedUpdateControls)
			throw new Error('Profile controls were not created');
		const canvas = within(canvasElement);
		const updatedProfile = {
			...storyProfile,
			firstName: 'Alex',
			lastName: 'Garcia',
			emailAddress: 'alex.garcia@example.com',
			zipCode: '80206',
		};

		renderedUpdateControls.userProfile$.next(updatedProfile);
		await waitFor(() =>
			expect(canvas.getByText(/alex garcia · 80206/i)).toBeVisible(),
		);
		expect(canvas.getByText('alex.garcia@example.com')).toBeVisible();

		renderedUpdateControls.userProfile$.next(storyProfile);
		await waitFor(() =>
			expect(canvas.getByText(/jordan garcia · 80205/i)).toBeVisible(),
		);
	},
};
