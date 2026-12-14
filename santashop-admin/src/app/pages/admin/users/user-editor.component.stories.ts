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
		await expect(
			canvas.getByText('Create user').closest('ion-button'),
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
			canvas.getByText('Save changes').closest('ion-button'),
		).not.toHaveAttribute('disabled');
		const password = canvas.getByLabelText('New password (optional)');
		const save = canvas.getByText('Save changes').closest('ion-button');
		await expect(password).toHaveAccessibleDescription('Passwords must be at least 8 characters.');
		await userEvent.type(password, 'short');
		await waitFor(() => expect(save).toHaveAttribute('disabled'));
		await userEvent.clear(password);
		await waitFor(() => expect(save).not.toHaveAttribute('disabled'));
		const roles = canvasElement.querySelector('ion-select');
		if (!roles) throw new Error('Missing role selection');
		const language =
			getDebugNode(roles)?.injector.get(AdminLanguageService);
		if (!language) throw new Error('Missing staff language provider');
		await userEvent.click(roles);
		const dialog = await within(
			canvasElement.ownerDocument.body,
		).findByRole('alertdialog', { name: 'Roles' });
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
			await waitFor(() => expect(dialog).not.toBeInTheDocument());
			expect(roles.value).toContain('admin');
		} finally {
			await dialog.closest('ion-alert')?.dismiss();
			await language.setLanguage('en');
		}
		await userEvent.click(await canvas.findByText('Cancel'));
	},
};
