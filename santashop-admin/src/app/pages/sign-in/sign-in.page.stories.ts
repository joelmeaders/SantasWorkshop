import { getDebugNode } from '@angular/core';
import { AuthService } from '@santashop/core';
import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { adminStoryDecorators } from '../../../../../.storybook/admin/admin-story.providers';
import { SignInPage } from './sign-in.page';

const meta = {
	title: 'Admin/Authentication/Sign In',
	component: SignInPage,
	decorators: adminStoryDecorators(),
	// Release metadata is fixture data here. The page unit test checks real config.
	render: (): {
		props: { environmentName: string; environmentVersion: string };
	} => ({
		props: {
			environmentName: '@santashop/admin_LOCAL',
			environmentVersion: '2026.09.0-beta.2',
		},
	}),
	parameters: {
		docs: {
			description: {
				component:
					'Staff sign-in with email validation, password validation, and a guarded submit action. Authentication stays local in this story.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		const login = canvas.getByText('Login');
		await expect(canvas.getByText('Sign in')).toBeVisible();
		const release = canvas.getByText(/@santashop\/admin_LOCAL/);
		await expect(release).toBeVisible();
		await expect(release).toHaveTextContent('2026.09.0-beta.2');
		await expect(login).toHaveAttribute('disabled');
		const email = canvas.getByRole('textbox', { name: 'Email Address' });
		const password = canvas.getByLabelText<HTMLInputElement>('Password', {
			selector: 'input',
		});
		const auth = getDebugNode(login)?.injector.get(AuthService);
		if (!auth) throw new Error('Missing sign-in provider');
		const input = crypto.randomUUID().slice(0, 10);
		await userEvent.type(password, `${input}{Enter}`);
		expect(auth.login).not.toHaveBeenCalled();
		await userEvent.type(email, 'not-an-address');
		await userEvent.tab();
		await waitFor(() => expect(email).toHaveAccessibleDescription('Invalid email address'));
		await userEvent.clear(email);
		await userEvent.type(email, 'staff@example.test');
		await waitFor(() => expect(email).not.toHaveAccessibleDescription('Invalid email address'));
		await waitFor(() => expect(login).toBeEnabled());
		await userEvent.click(password);
		await fireEvent.keyDown(password, { key: 'Enter', isComposing: true });
		expect(auth.login).not.toHaveBeenCalled();
		await userEvent.keyboard('{Enter}');
		await waitFor(() =>
			expect(auth.login).toHaveBeenCalledWith({
				emailAddress: 'staff@example.test',
				password: input,
			}),
		);
		expect(auth.login).toHaveBeenCalledOnce();
		password.blur();
		password.form?.reset();
	},
} satisfies Meta<typeof SignInPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyForm: Story = {};
