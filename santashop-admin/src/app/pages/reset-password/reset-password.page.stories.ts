import { getDebugNode } from '@angular/core';
import { AuthService } from '@santashop/core';
import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { adminStoryDecorators } from '../../../../../.storybook/admin/admin-story.providers';
import { ResetPasswordPage } from './reset-password.page';
const meta = {
	title: 'Admin/Authentication/Password Reset',
	component: ResetPasswordPage,
	decorators: adminStoryDecorators(),
	play: async ({ canvasElement }): Promise<void> => {
		const c = within(canvasElement);
		await expect(c.getByText('Reset your password')).toBeVisible();
		await expect(c.getByText('Back to sign in')).toBeVisible();
	},
} satisfies Meta<ResetPasswordPage>;
export default meta;
type Story = StoryObj<ResetPasswordPage>;
export const EmptyForm: Story = {};
export const AcceptedRequest: Story = {
	play: async ({ canvasElement }): Promise<void> => {
		const c = within(canvasElement);
		const email = c.getByRole('textbox', { name: 'Email Address' });
		const auth = getDebugNode(
			c.getByText('Reset your password'),
		)?.injector.get(AuthService);
		if (!auth) throw new Error('Missing password reset provider');
		await userEvent.click(c.getByRole('button', { name: /request|send|reset/i }));
		expect(email).toHaveFocus();
		await userEvent.type(email, 'staff@example.test');
		await fireEvent.keyDown(email, { key: 'Enter', isComposing: true });
		expect(auth.resetPassword).not.toHaveBeenCalled();
		await userEvent.keyboard('{Enter}');
		await expect(await c.findByText(/If an account exists/)).toBeVisible();
		expect(auth.resetPassword).toHaveBeenCalledOnce();
		expect(auth.resetPassword).toHaveBeenCalledWith('staff@example.test');
		await userEvent.click(c.getByText('Use a different email'));
		const next = await c.findByRole('textbox', { name: 'Email Address' });
		await waitFor(() => expect(next).toHaveFocus());
		expect(next).toHaveValue('');
		await userEvent.type(next, 'staff@example.test{Enter}');
		await expect(await c.findByText(/If an account exists/)).toBeVisible();
	},
};
export const SpanishDark: Story = {
	parameters: { adminLanguage: 'es', adminTheme: 'dark' },
	play: async ({ canvasElement }): Promise<void> => {
		const c = within(canvasElement);
		await expect(c.getByText('Restablezca su contraseña')).toBeVisible();
	},
};
