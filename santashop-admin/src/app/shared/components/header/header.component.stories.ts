import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { adminStoryDecorators } from '../../../../../../.storybook/admin/admin-story.providers';
import { HeaderComponent } from './header.component';

const meta = {
	title: 'Admin/Shared/Header',
	component: HeaderComponent,
	decorators: adminStoryDecorators(),
	args: { title: 'Customer Check-In', backRoute: '/admin/landing' },
	parameters: {
		docs: {
			description: {
				component:
					'Shared page header with a clear page title and back navigation to the admin landing page.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Customer Check-In')).toBeVisible();
		expect(canvas.getByRole('link', { name: 'Go back' })).toBeVisible();
		const language = canvas.getByRole('button', { name: 'EN / ES: Language' });
		await userEvent.click(language);
		const preferences = await canvas.findByRole('dialog', { name: 'EN / ES: Language' });
		expect(within(preferences).getByRole('button', { name: 'English' })).toHaveFocus();
		await userEvent.click(within(preferences).getByRole('button', { name: 'OK' }));
		await waitFor(() => expect(language).toHaveFocus());
	},
} satisfies Meta<HeaderComponent>;

export default meta;
type Story = StoryObj<HeaderComponent>;

export const Default: Story = {};
