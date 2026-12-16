import { getDebugNode } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { expect, fireEvent, spyOn, userEvent, waitFor, within } from 'storybook/test';
import {
	customerStoryDecorators,
	type CustomerStoryControls,
	createCustomerStoryControls,
	getAction,
	storyRegistration,
} from '../../../../../../.storybook/registration/customer-story.helpers';
import { PreRegistrationService } from '../../../core/services/pre-registration.service';
import { OverviewPage } from './overview.page';

const draftRegistration = {
	...storyRegistration,
	registrationSubmittedOn: undefined,
};
const emptyDraftRegistration = {
	...draftRegistration,
	children: [],
	dateTimeSlot: undefined,
};

let renderedReadinessControls: CustomerStoryControls | undefined;
const createReadinessControls = (): CustomerStoryControls => {
	const controls = createCustomerStoryControls({
		registration: emptyDraftRegistration,
	});
	renderedReadinessControls = controls;
	return controls;
};

const meta = {
	title: 'Registration/Workspace/Registration Overview',
	component: OverviewPage,
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'The complete customer workspace combines child, appointment, review, email, and submission actions.',
			},
		},
	},
} satisfies Meta<OverviewPage>;

export default meta;
type Story = StoryObj<OverviewPage>;

export const ReadyToSubmit: Story = {
	decorators: customerStoryDecorators({ registration: draftRegistration }),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(
			canvas.getByRole('heading', { name: /registration/i, level: 1 }),
		).toBeVisible();
		expect(canvas.getByText('Maya Garcia')).toBeVisible();
		await userEvent.click(canvas.getByText('Maya Garcia'));
		const dialog = await canvas.findByRole('dialog', { name: 'Child details' });
		const save = within(dialog).getByRole('button', { name: 'Save Changes' });
		await waitFor(() => expect(save).toBeEnabled());
		const registration = getDebugNode(save)?.injector.get(PreRegistrationService);
		if (!registration) throw new Error('Missing draft service');
		const request = spyOn(registration, 'saveDraftChild').mockRejectedValueOnce(new Error('Try saving again.'));
		try {
			await userEvent.click(save);
			const problem = await within(dialog).findByRole('alert');
			expect(problem).toHaveTextContent('Try saving again.');
			expect(within(dialog).getByLabelText('First Name')).toHaveValue('Maya');
			await waitFor(() => expect(save).toBeEnabled());
			await userEvent.click(save);
			await waitFor(() => expect(dialog).not.toBeInTheDocument());
			expect(canvas.getByRole('button', { name: /Maya Garcia/ })).toHaveFocus();
		} finally {
			request.mockRestore();
		}
		const message = await within(canvasElement.ownerDocument.body).findByText(/Child saved\./);
		const toast = message.closest('[role="status"]');
		expect(toast).toBeVisible();
		await fireEvent.touchStart(message, { touches: [new Touch({ identifier: 1, target: message, clientY: 60 })] });
		await fireEvent.touchEnd(message, { changedTouches: [new Touch({ identifier: 1, target: message, clientY: 4 })] });
		await waitFor(() => expect(toast).not.toBeInTheDocument());
		const review = (): HTMLButtonElement | null =>
			canvasElement.querySelector('#reviewAndSubmitButton');
		const editChild = (): Element | null =>
			canvasElement.querySelector('[data-child-id="101"]');
		expect(editChild()).toBeVisible();
		const changeTime = getAction(canvasElement, /change time/i);
		expect(changeTime).toBeVisible();
		changeTime.focus();
		await userEvent.tab();
		const reviewInCard = (): HTMLElement =>
			canvas.getByRole('button', { name: 'Review registration' });
		const reviewSection = canvas.getByRole('region', { name: 'Submit' });
		expect(reviewInCard()).toHaveFocus();
		const reminder = canvas.getByRole('status', { name: /one last step/i });
		expect(reviewInCard().getBoundingClientRect().bottom).toBeLessThanOrEqual(
			reminder.getBoundingClientRect().top,
		);
		await userEvent.tab();
		const reviewNow = getAction(canvasElement, /review & submit/i);
		expect(reviewNow).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(reviewSection).toHaveFocus());
		expect(review()).toBeNull();
		expect(editChild()).toBeNull();
		expect(canvas.queryByText(/change time/i)).toBeNull();
		window.dispatchEvent(new Event('online'));
		await waitFor(() => expect(review()).toBeVisible());
		await userEvent.click(getAction(canvasElement, /review & submit/i));
		await waitFor(() => expect(review()).toBeNull());
		await userEvent.click(getAction(canvasElement, /make changes/i));
		await waitFor(() => expect(reviewInCard()).toHaveFocus());
		await userEvent.keyboard('{Enter}');
		await waitFor(() => expect(reviewSection).toHaveFocus());
		await userEvent.click(getAction(canvasElement, /make changes/i));
		await waitFor(() => expect(reviewInCard()).toHaveFocus());
		await waitFor(() => expect(review()).toBeVisible());
		expect(editChild()).toBeVisible();
		expect(getAction(canvasElement, /change time/i)).toBeVisible();
		// The last edit can interrupt the review's smooth scroll. Show the focused action.
		reviewInCard().scrollIntoView({ block: 'center', behavior: 'instant' });
	},
};

export const RegistrationReadinessUpdates: Story = {
	decorators: customerStoryDecorators({ controls: createReadinessControls }),
	play: async ({ canvasElement }) => {
		if (!renderedReadinessControls)
			throw new Error('Readiness controls were not created');
		const canvas = within(canvasElement);
		expect(
			canvasElement.querySelector('#reviewAndSubmitButton'),
		).toBeNull();

		renderedReadinessControls.updateRegistration(draftRegistration);
		await waitFor(() =>
			expect(
				canvasElement.querySelector('#reviewAndSubmitButton'),
			).toBeInTheDocument(),
		);
		expect(canvas.getByText('Maya Garcia')).toBeVisible();

		renderedReadinessControls.updateRegistration(emptyDraftRegistration);
		await waitFor(() =>
			expect(
				canvasElement.querySelector('#reviewAndSubmitButton'),
			).toBeNull(),
		);
		expect(canvas.getByText(/add every child/i)).toBeVisible();
	},
};
