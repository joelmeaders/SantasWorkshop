import {
	type Meta,
	type StoryObj,
} from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { customerStoryDecorators } from '../../../../../../.storybook/registration/customer-story.helpers';
import { ReferralSelectionModalComponent } from './referral-selection-modal.component';

const meta = {
	title: 'Registration/Account/Referral Selection',
	component: ReferralSelectionModalComponent,
	decorators: customerStoryDecorators(),
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'A searchable referral list with a validated free-text Other option.',
			},
		},
	},
} satisfies Meta<ReferralSelectionModalComponent>;

export default meta;
type Story = StoryObj<ReferralSelectionModalComponent>;

export const ScrollToLastOption: Story = {
	render: () => ({
		template: `
			<button type="button" (click)="sheet.showModal()">Open sheet</button>
			<dialog #sheet class="shop-modal" aria-label="How did you hear about us?">
				<app-referral-selection-modal class="shop-page" />
			</dialog>
		`,
	}),
	play: async ({ canvasElement }) => {
		const modal = canvasElement.querySelector(
			'dialog.shop-modal',
		) as HTMLDialogElement;
		await userEvent.click(
			within(canvasElement).getByRole('button', { name: 'Open sheet' }),
		);
		await waitFor(() => expect(modal).toBeVisible(), { timeout: 10000 });
		await waitFor(() =>
			expect(
				modal.querySelectorAll('.referral-option').length,
			).toBeGreaterThan(10),
		);
		const content = modal.querySelector(
			'.shop-content',
		) as HTMLElement;
		await waitFor(() =>
			expect(content.getBoundingClientRect().height).toBeGreaterThan(200),
		);
		content.scrollTo(0, content.scrollHeight);
		const options =
			modal.querySelectorAll<HTMLButtonElement>('.referral-option');
		const last = options[options.length - 1];
		await waitFor(() => {
			const scrollBounds = content.getBoundingClientRect();
			const lastBounds = last.getBoundingClientRect();
			expect(lastBounds.bottom).toBeLessThanOrEqual(scrollBounds.bottom);
			expect(lastBounds.top).toBeGreaterThanOrEqual(scrollBounds.top);
			expect(scrollBounds.bottom).toBeLessThanOrEqual(window.innerHeight);
		});
		await userEvent.click(last);
		expect(within(modal).getByText(/you selected/i)).toBeVisible();
		await userEvent.click(
			modal.querySelector('#resetReferralButton') as HTMLElement,
		);
		content.scrollTo(0, content.scrollHeight);
	},
};

export const SearchAndSelect: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const search = canvas.getByRole('searchbox');
		const denver = { name: 'Denver Health' };
		expect(canvas.getByRole('button', denver)).toBeVisible();
		await userEvent.type(search, 'whiz');
		await waitFor(() =>
			expect(canvas.queryByRole('button', denver)).toBeNull(),
		);
		await userEvent.click(
			canvas.getByRole('button', { name: 'Whiz Kids' }),
		);
		expect(await canvas.findByText(/you selected/i)).toBeVisible();
		expect(canvas.getByText('Whiz Kids')).toBeVisible();
		await waitFor(() =>
			expect(
				canvasElement.querySelector('#saveReferralButton'),
			).toBeEnabled(),
		);
		await userEvent.click(canvas.getByText('Reset'));
		expect(await canvas.findByRole('button', denver)).toBeVisible();
		const other = canvas.getByRole('button', { name: /^other/i });
		await userEvent.click(other);
		expect(await canvas.findByText(/you selected/i)).toBeVisible();
		await waitFor(() =>
			expect(
				canvasElement.querySelector('#saveReferralButton'),
			).toBeDisabled(),
		);
	},
};

export const ExistingOtherReferral: Story = {
	args: { currentValue: 'Other:Neighborhood flyer' },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(canvas.getByText(/you selected/i)).toBeVisible();
		expect(
			canvasElement.querySelector('#saveReferralButton'),
		).toBeEnabled();
		await userEvent.click(canvas.getByText('Reset'));
		expect(await canvas.findByRole('searchbox')).toBeVisible();
	},
};
