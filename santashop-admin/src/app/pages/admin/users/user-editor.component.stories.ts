import { getDebugNode } from '@angular/core';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	adminStoryDecorators,
	demoStaffAccounts,
} from '../../../../../../.storybook/admin/admin-story.providers';
import { UserEditorComponent } from './user-editor.component';

const meta = {
	title: 'Admin/Users/User Editor',
	component: UserEditorComponent,
	decorators: adminStoryDecorators(),
	args: { isOwner: true },
	parameters: {
		docs: {
			description: {
				component:
					'Create or edit an elevated staff account. Owners can grant administrator access. Administrators can grant check-in access.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('New User')).toBeVisible();
		expect(canvas.getByLabelText('Display name')).toBeRequired();
		expect(canvas.getByLabelText('Password')).toBeRequired();
		await expect(
			canvas.getByText('Create user').closest('button'),
		).toHaveAttribute('disabled');
		await userEvent.click(canvas.getByText('Cancel'));
	},
} satisfies Meta<UserEditorComponent>;

export default meta;
type Story = StoryObj<UserEditorComponent>;

export const NewStaffUser: Story = {};

export const EditAdministrator: Story = {
	args: { account: demoStaffAccounts[0] },
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Edit User')).toBeVisible();
		await expect(
			canvas.getByText(
				'Email addresses cannot be changed after creation.',
			),
		).toBeVisible();
		await expect(
			canvas.getByText('Save changes').closest('button'),
		).not.toHaveAttribute('disabled');
		const password = canvas.getByLabelText('New password (optional)');
		const save = canvas.getByText('Save changes').closest('button');
		await expect(password).toHaveAccessibleDescription('Passwords must be at least 8 characters.');
		expect(password).not.toBeRequired();
		await userEvent.type(password, 'short');
		password.blur();
		await waitFor(() => expect(password).toBeInvalid());
		await waitFor(() => expect(save).toHaveAttribute('disabled'));
		await userEvent.clear(password);
		await waitFor(() => expect(password).toBeValid());
		await waitFor(() => expect(save).not.toHaveAttribute('disabled'));
		const roles = canvasElement.querySelector('shop-select');
		if (!roles) throw new Error('Missing role selection');
		const language =
			getDebugNode(roles)?.injector.get(AdminLanguageService);
		if (!language) throw new Error('Missing staff language provider');
		const trigger = within(roles).getByRole('button');
		await userEvent.click(trigger);
		const dialog = await within(
			canvasElement.ownerDocument.body,
		).findByRole('dialog', { name: 'Roles' });
		const choices = within(dialog);
		try {
			const admin = await choices.findByRole('checkbox', {
				name: 'Administrator',
				checked: true,
			});
			await userEvent.click(admin);
			await waitFor(() => expect(admin).not.toBeChecked());
			await language.setLanguage('es');
			expect(
				await choices.findByRole('checkbox', {
					name: 'Administrador',
					checked: false,
				}),
			).toBeVisible();
			await userEvent.click(choices.getByText('Cancelar'));
			await waitFor(() => expect(dialog).not.toBeVisible());
			expect(trigger).toHaveFocus();
			expect(trigger).toHaveAccessibleName(/Administrador/);
		} finally {
			if (dialog.hasAttribute('open')) await userEvent.keyboard('{Escape}');
			await language.setLanguage('en');
		}
		await userEvent.click(trigger);
		await userEvent.click(await choices.findByRole('checkbox', { name: 'Administrator' }));
		await userEvent.click(choices.getByRole('checkbox', { name: 'Check-In' }));
		await userEvent.click(choices.getByRole('button', { name: 'OK' }));
		await waitFor(() => expect(save).toBeDisabled());
		expect(trigger).toHaveAccessibleName(/select roles/i);
		await userEvent.click(trigger);
		await userEvent.click(await choices.findByRole('checkbox', { name: 'Administrator' }));
		await userEvent.click(choices.getByRole('checkbox', { name: 'Check-In' }));
		await userEvent.click(choices.getByRole('button', { name: 'OK' }));
		await waitFor(() => expect(save).toBeEnabled());
		await userEvent.click(await canvas.findByText('Cancel'));
	},
};
