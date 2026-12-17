import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { DateTimeSlot } from '@santashop/models';
import {
	adminStoryDecorators,
	getAdminStoryFixtures,
} from '../../../../../../../.storybook/admin/admin-story.providers';
import { ScheduleEditorPage } from './schedule-editor.page';

const slots: DateTimeSlot[] = [
	{
		id: 'past-october',
		programYear: 2026,
		dateTime: new Date('2026-10-01T16:00:00Z'),
		enabled: false,
		maxSlots: 20,
		slotsReserved: 10,
	},
	{
		id: 'current-november',
		programYear: 2026,
		dateTime: new Date('2026-11-12T16:00:00Z'),
		enabled: true,
		maxSlots: 20,
		slotsReserved: 20,
	},
	{
		id: 'future-december',
		programYear: 2026,
		dateTime: new Date('2026-12-12T16:00:00Z'),
		enabled: false,
		maxSlots: 20,
		slotsReserved: 0,
	},
];
const meta = {
	title: 'Admin/Waiting List/Year Round Slot Controls',
	component: ScheduleEditorPage,
	decorators: adminStoryDecorators({ slots, persistSlotChanges: true }),
	parameters: {
		docs: {
			description: {
				component:
					'Operators can open and close slots in any month, including past dates. Customers can only choose future appointments.',
			},
		},
	},
} satisfies Meta<ScheduleEditorPage>;
export default meta;
type Story = StoryObj<ScheduleEditorPage>;
export const OctoberNovemberDecember: Story = {};
export const IndividualOpenAndClose: Story = {
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		const row = canvas.getByRole('checkbox', { name: 'Select schedule past-october' }).closest('article');
		if (!row) throw new Error('October schedule missing');
		const edit = within(row).getByText('Edit schedule');
		await userEvent.click(edit);
		const toggle = within(row).getByRole('switch', { name: 'Enabled' });
		const fixtures = getAdminStoryFixtures(canvasElement);
		for (const enabled of [true, false]) {
			await expect(toggle).toBeEnabled();
			await userEvent.click(toggle);
			await waitFor(() => expect(fixtures.slots$.value.find(slot => slot.id === 'past-october')?.enabled).toBe(enabled));
		}
		await expect(toggle).toBeEnabled();
		await userEvent.click(edit);
		await expect(getComputedStyle(row).opacity).toBe('1');
		edit.blur();
		canvas.getByRole('main').scrollTo(0, 0);
		await expect(canvas.getByRole('status')).toHaveTextContent('Disabled 1 schedule.');
	},
};

function changeAll(enabled: boolean): NonNullable<Story['play']> {
	return async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await userEvent.click(canvas.getByText('Select all'));
		await userEvent.click(canvas.getByRole('button', { name: /Enabled state/ }));
		const dialog = within(await canvas.findByRole('dialog', { name: 'Enabled state' }));
		await userEvent.click(dialog.getByRole('radio', { name: enabled ? 'Enabled' : 'Disabled' }));
		await userEvent.click(dialog.getByRole('button', { name: 'OK' }));
		await userEvent.click(canvas.getByRole('button', { name: 'Apply to 3 selected' }));
		const fixtures = getAdminStoryFixtures(canvasElement);
		await waitFor(() => expect(fixtures.slots$.value.map(slot => slot.enabled)).toEqual(slots.map(() => enabled)));
	};
}
export const BulkOpen: Story = { play: changeAll(true) };
export const BulkClose: Story = { play: changeAll(false) };
export const SpanishLight: Story = { parameters: { adminLanguage: 'es' } };
export const SpanishDark: Story = {
	parameters: { adminLanguage: 'es', adminTheme: 'dark' },
};
export const EnglishDark: Story = { parameters: { adminTheme: 'dark' } };
