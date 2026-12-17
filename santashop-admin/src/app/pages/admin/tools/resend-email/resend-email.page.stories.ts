import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { adminStoryDecorators } from '../../../../../../../.storybook/admin/admin-story.providers';
import { ResendEmailPage } from './resend-email.page';

const meta = {
	title: 'Admin/Tools/Resend Registration Email',
	component: ResendEmailPage,
	decorators: adminStoryDecorators(),
	parameters: {
		docs: {
			description: {
				component:
					'Lookup and resend workflow for a completed registration. The story uses local lookup and callable fakes.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText(/Enter the customer's email address/)).toBeVisible();
		const send = canvas.getByRole('button', { name: 'Send Email' });
		await expect(send).toBeDisabled();
		const queue = canvas.getByRole('textbox', { name: /Failed email queue ID/ });
		await userEvent.type(queue, 'story-failed-receipt');
		const consent = canvas.getByRole('checkbox', { name: /I reviewed the uncertain delivery/ });
		await userEvent.click(consent);
		await waitFor(() => expect(consent).toBeChecked());
		await userEvent.click(send);
		await waitFor(() => expect(consent).not.toBeChecked());
		await expect(queue).toHaveValue('');
		await expect(send).toBeDisabled();
		await userEvent.tab({ shift: true });
		await expect(consent).toHaveFocus();
	},
} satisfies Meta<ResendEmailPage>;

export default meta;
type Story = StoryObj<ResendEmailPage>;

export const AwaitingEmailAddress: Story = {};
