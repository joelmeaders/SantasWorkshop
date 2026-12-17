import { ModalController } from '@santashop/core/ui';
import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import {
	adminStoryDecorators,
	demoChildren,
} from '../../../../../../.storybook/admin/admin-story.providers';
import { ManageChildrenComponent } from './manage-children.component';

const meta = {
	title: 'Admin/Shared/Manage Children',
	component: ManageChildrenComponent,
	decorators: adminStoryDecorators(),
	args: { children: demoChildren },
	parameters: {
		docs: {
			description: {
				component:
					'Child roster used by registration and check-in review. Staff can add, edit, or remove each child.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Ava Rivera')).toBeVisible();
		await expect(canvas.getByText('Mateo Rivera')).toBeVisible();
		const row = canvas.getByRole('button', { name: /Ava Rivera/ });
		expect(row).toHaveAttribute('aria-expanded', 'false');
		row.focus();
		await userEvent.keyboard('{Enter}{Tab}');
		const edit = canvas.getByRole('button', { name: 'Edit' });
		expect(edit).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		const body = within(canvasElement.ownerDocument.body);
		const dialog = await body.findByRole('dialog', { name: 'Add/Edit Child' });
		expect(within(dialog).getByDisplayValue('Ava')).toBeVisible();
		await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		await waitFor(() => expect(edit).toHaveFocus());
		await userEvent.keyboard('{Escape}');
		expect(row).toHaveFocus();
		expect(edit).not.toBeVisible();
		await fireEvent.touchStart(row, { touches: [new Touch({ identifier: 1, target: row, clientX: 200, clientY: 20 })] });
		await fireEvent.touchEnd(row, { changedTouches: [new Touch({ identifier: 1, target: row, clientX: 30, clientY: 22 })] });
		await waitFor(() => expect(edit).toBeVisible());
		await userEvent.click(row);
		await userEvent.click(canvas.getByText('Add Child'));
		const add = await body.findByRole('dialog', { name: 'Add/Edit Child' });
		expect(within(add).getByRole('button', { name: 'Save Child' })).toBeDisabled();
		await userEvent.click(within(add).getByRole('button', { name: 'Cancel' }));
		await waitFor(() => expect(add).not.toBeInTheDocument());
		await expect(canvas.getByText('2')).toBeVisible();
	},
} satisfies Meta<ManageChildrenComponent>;

export default meta;
type Story = StoryObj<ManageChildrenComponent>;

export const FamilyWithTwoChildren: Story = {
	decorators: [applicationConfig({ providers: [ModalController] })],
};

export const NoChildren: Story = {
	args: { children: [] },
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(canvas.getByText('Add all children 11 years old or younger')).toBeVisible();
		await userEvent.click(canvas.getByText('Add Child'));
	},
};
