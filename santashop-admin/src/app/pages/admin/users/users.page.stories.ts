import { getDebugNode } from '@angular/core';
import { AdminLanguageService } from '../../../shared/preferences/admin-language.service';
import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	adminStoryDecorators,
	getAdminStoryFixtures,
} from '../../../../../../.storybook/admin/admin-story.providers';
import { UsersPage } from './users.page';

const meta = {
	title: 'Admin/Users/User Management',
	component: UsersPage,
	decorators: adminStoryDecorators(),
	parameters: {
		docs: {
			description: {
				component:
					'Staff-account roster with role badges and owner-aware edit, password-reset, and delete actions.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Morgan Admin')).toBeVisible();
		await expect(canvas.getByText('Casey Check-In')).toBeVisible();
		const fixtures = getAdminStoryFixtures(canvasElement);
		const loadedAccounts = fixtures.staffAccounts$.value;
		fixtures.staffAccounts$.next([loadedAccounts[0]]);
		await waitFor(() =>
			expect(
				canvas.queryByText('Casey Check-In'),
			).not.toBeInTheDocument(),
		);
		fixtures.staffAccounts$.next(loadedAccounts);
		await expect(await canvas.findByText('Casey Check-In')).toBeVisible();
		await userEvent.click(canvas.getByText('Refresh users'));
		await userEvent.click(canvas.getByTitle('Add user'));
	},
} satisfies Meta<UsersPage>;

export default meta;
type Story = StoryObj<UsersPage>;

export const OwnerView: Story = {};

export const AdministratorView: Story = {
	decorators: adminStoryDecorators({ isOwner: false }),
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		const editButtons = canvas.getAllByTitle('Edit user');
		await expect(editButtons).toHaveLength(1);
		for (const label of ['Edit user', 'Delete user', 'Reset password']) {
			const button = canvas.getByTitle(label).shadowRoot?.querySelector('button');
			await expect(button).toHaveAccessibleName(label + ', Casey Check-In');
		}
		const add = canvas.getByTitle('Add user').shadowRoot?.querySelector('button');
		const preferences = canvasElement.querySelector('.preferences-trigger')?.shadowRoot?.querySelector('button');
		const back = canvasElement.querySelector('ion-button[routerdirection]')?.shadowRoot?.querySelector('a');
		await expect(add).toHaveAccessibleName('Add user');
		await expect(preferences).toHaveAccessibleName('EN / ES: Language');
		await expect(back).toHaveAccessibleName('Go back');
		const language = getDebugNode(editButtons[0])?.injector.get(AdminLanguageService);
		if (!language) throw new Error('Missing staff language provider');
		try {
			await language.setLanguage('es');
			const edit = await canvas.findByTitle('Editar usuario');
			await expect(edit.shadowRoot?.querySelector('button')).toHaveAccessibleName('Editar usuario, Casey Check-In');
			await expect(add).toHaveAccessibleName('Agregar usuario');
			await expect(preferences).toHaveAccessibleName('EN / ES: Idioma');
			await expect(back).toHaveAccessibleName('Volver');
		} finally {
			await language.setLanguage('en');
			await canvas.findByTitle('Edit user');
		}
		const adminRow = canvas.getByText('Morgan Admin').closest('ion-item');
		await expect(adminRow?.querySelector('ion-buttons')).toBeNull();
		await expect(canvas.getAllByTitle('Reset password')).toHaveLength(1);
		await expect(canvas.getAllByTitle('Delete user')).toHaveLength(1);
	},
};
