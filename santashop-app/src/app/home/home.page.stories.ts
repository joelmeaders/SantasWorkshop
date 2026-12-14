import type { Meta, StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { customerStoryDecorators } from '../../../../.storybook/registration/customer-story.helpers';
import { HomePage } from './home.page';

const meta = {
	title: 'Registration/Account/Home and Sign In',
	component: HomePage,
	decorators: customerStoryDecorators({ mode: 'sign-in' }),
	// Release metadata is fixture data, as in the staff sign-in story.
	render: (): {
		props: { environmentName: string; environmentVersion: string };
	} => ({
		props: {
			environmentName: '@santashop/app_LOCAL',
			environmentVersion: '2026.09.0-beta.7',
		},
	}),
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'The public entry page supports account choice, sign-in, and password reset states.',
			},
		},
	},
} satisfies Meta<HomePage>;

export default meta;
type Story = StoryObj<HomePage>;

export const SocialLinks: Story = {
	play: async ({ canvasElement }) => {
		const content = canvasElement.querySelector(
			'ion-content',
		) as HTMLIonContentElement;
		await content.scrollToBottom(0);
		for (const [name, href] of [
			['Facebook', 'https://www.facebook.com/denversantaclausshop/'],
			['Instagram', 'https://www.instagram.com/denversantaclausshop/'],
		]) {
			const button = canvasElement.querySelector(
				`.social-links ion-button[href="${href}"]`,
			) as HTMLIonButtonElement;
			await waitFor(() =>
				expect(
					button.shadowRoot?.querySelector('a'),
				).toHaveAccessibleName(name),
			);
			expect(button.href).toBe(href);
			expect(button.target).toBe('_blank');
			expect(button.rel).toBe('noopener noreferrer');
		}
	},
};

export const SignIn: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(canvas.getByRole('heading', { name: /sign in/i })).toBeVisible();
		const logo = canvas.getByRole('img', { name: /santa claus/i });
		expect(logo).toHaveAttribute('fetchpriority', 'high');
		expect(logo).toHaveAttribute('width', '491');
		expect(logo).toHaveAttribute('height', '482');
		const email = canvas.getByRole('textbox', { name: 'Email' });
		const password = canvas.getByLabelText(/^Password/, {
			selector: 'input',
		});
		const submit = canvas.getByText('Sign In', { selector: 'ion-button' });
		expect(submit).toBeDisabled();
		await userEvent.type(email, 'jordan.garcia@example.com');
		await userEvent.type(password, 'northpole2026');
		await waitFor(() => expect(submit).toBeEnabled());
		await userEvent.click(submit);
		expect(email).toHaveValue('jordan.garcia@example.com');
	},
};
