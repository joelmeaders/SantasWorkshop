import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	adminStoryDecorators,
	demoChildren,
	getAdminStoryComponent,
} from '../../../../../../.storybook/admin/admin-story.providers';
import { RegistrationPage } from './registration.page';

const meta = {
	title: 'Admin/Registration/On-Site Registration',
	component: RegistrationPage,
	decorators: adminStoryDecorators(),
	parameters: {
		docs: {
			description: {
				component:
					'On-site family registration form with guardian, referral, child, and newsletter fields before immediate check-in.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		const component = getAdminStoryComponent<RegistrationPage>(
			canvasElement,
			'admin-registration',
		);
		await expect(canvas.getByText('Parent / Guardian')).toBeVisible();
		for (const name of ['First Name', 'Last Name', 'Email', 'Zip Code']) {
			expect(canvas.getByRole('textbox', { name })).toBeRequired();
		}
		await expect(
			canvas.getByText('Add all children 11 years old or younger'),
		).toBeVisible();
		for (const [name, value, error] of [
			['Email', 'invalid', 'Must be a valid email address'],
			['Zip Code', '123', 'Enter 5 digit zip code'],
		]) {
			const input = canvas.getByRole('textbox', { name });
			await userEvent.type(input, value);
			await userEvent.tab();
			await waitFor(() => expect(input).toHaveAccessibleDescription(error));
		}
		const newsletter = canvas.getByRole('checkbox', { name: 'Receive occasional emails about our events and services' });
		await userEvent.click(newsletter);
		await waitFor(() => expect(newsletter).toBeChecked());
		component.reset();
		await waitFor(() => expect(newsletter).toHaveAttribute('aria-checked', 'false'));
		await component.addChild(demoChildren[0]);
		await expect(await canvas.findByText('Ava Rivera')).toBeVisible();
		await component.removeChild(demoChildren[0].id);
		await waitFor(() =>
			expect(canvas.queryByText('Ava Rivera')).not.toBeInTheDocument(),
		);
		await userEvent.click(canvas.getByText('Pick Agency'));
		await expect(
			canvas.getByText('Yes, continue').closest('ion-item'),
		).toHaveAttribute('disabled');
	},
} satisfies Meta<typeof RegistrationPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyRegistration: Story = {};
