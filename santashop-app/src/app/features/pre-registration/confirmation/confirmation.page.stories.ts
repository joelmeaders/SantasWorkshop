import type { Meta, StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	customerStoryDecorators,
	type CustomerStoryControls,
	createCustomerStoryControls,
	getAction,
} from '../../../../../../.storybook/registration/customer-story.helpers';
import { ConfirmationPage } from './confirmation.page';

let renderedPermissionControls: CustomerStoryControls | undefined;
const createConfirmedControls = (): CustomerStoryControls => {
	return createCustomerStoryControls();
};
const createPermissionControls = (): CustomerStoryControls => {
	const controls = createCustomerStoryControls();
	renderedPermissionControls = controls;
	return controls;
};

const meta = {
	title: 'Registration/Confirmation/Registration Ticket',
	component: ConfirmationPage,
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'The submitted registration ticket includes a synthetic non-valid sample code, appointment, children, and event directions.',
			},
		},
	},
} satisfies Meta<ConfirmationPage>;

export default meta;
type Story = StoryObj<ConfirmationPage>;

async function returnToTicket(canvas: HTMLElement): Promise<void> {
	const content = canvas.querySelector<HTMLElement>('.shop-content');
	if (!content) throw new Error('Missing ticket content');
	const qr = within(content).getByRole('img', { name: /QR/i });
	content.scrollTo({ top: 0, behavior: 'instant' });
	await waitFor(() => expect(content.scrollTop).toBe(0));
	// Short screens need to scroll past the ticket heading to show the entire code.
	qr.scrollIntoView({ block: 'nearest', behavior: 'instant' });
	await waitFor(() => {
		const bounds = qr.getBoundingClientRect();
		const viewport = content.getBoundingClientRect();
		expect(bounds.top).toBeGreaterThanOrEqual(viewport.top - 1);
		expect(bounds.bottom).toBeLessThanOrEqual(viewport.bottom + 1);
	});
}

export const ConfirmedRegistration: Story = {
	decorators: customerStoryDecorators({ controls: createConfirmedControls }),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const information = canvasElement.querySelector('#event-information');
		expect(information).toHaveTextContent('1812 35th Street');
		expect(information).toHaveTextContent('Denver, CO 80216');
		expect(information).toHaveTextContent(
			'December 11, 12, 14, and 15, 2026',
		);
		expect(information).toHaveTextContent(
			'Parking is on the west side of the building off of Brighton Blvd.',
		);
		expect(getAction(canvasElement, /google maps/i)).toHaveProperty(
			'href',
			'https://www.google.com/maps/dir/?api=1&destination=1812%2035th%20Street%2C%20Denver%2C%20CO%2080216',
		);
		expect(getAction(canvasElement, /apple maps/i)).toHaveProperty(
			'href',
			'https://maps.apple.com/?daddr=1812%2035th%20Street%2C%20Denver%2C%20CO%2080216',
		);
		expect(canvas.getByText('Maya Garcia')).toBeVisible();
		expect(canvas.getByText('Theo Garcia')).toBeVisible();
		await waitFor(() => expect(canvas.getByRole('img', { name: /QR/i })).toHaveAttribute(
			'src', expect.stringMatching(/^data:image\/svg\+xml/),
		));
		for (const name of [/google maps/i, /apple maps/i]) {
			const link = getAction(canvasElement, name);
			expect(link).toHaveAttribute('target', '_blank');
			expect(link).toHaveAttribute('rel', 'noopener noreferrer');
		}
		const change = getAction(
			canvasElement,
			/change.*date|change.*time/i,
		);
		await userEvent.click(change);
		expect(change).toBeEnabled();
		expect(
			getAction(canvasElement, /cancel registration/i),
		).toBeEnabled();
		await returnToTicket(canvasElement);
	},
};

export const ConfirmedRegistrationSpanish: Story = {
	decorators: customerStoryDecorators({
		controls: createConfirmedControls,
		language: 'es',
	}),
	play: async ({ canvasElement }) => {
		expect(within(canvasElement).getByRole('img', { name: 'Código QR de registro' })).toBeVisible();
		const information =
			canvasElement.querySelector<HTMLElement>('#event-information');
		const content = canvasElement.querySelector<HTMLElement>('.shop-content');
		if (!information || !content)
			throw new Error('Missing event details or ticket content');
		await userEvent.click(
			getAction(canvasElement, /información sobre el evento/i),
		);
		await waitFor(() => expect(information).toHaveFocus());
		const heading = within(information).getByRole('heading', {
			name: 'Información del evento',
		});

		let previousTop: number | undefined;
		await waitFor(() => {
			const bounds = heading.getBoundingClientRect();
			const viewport = content.getBoundingClientRect();
			expect(bounds.top).toBeGreaterThanOrEqual(viewport.top - 1);
			expect(bounds.bottom).toBeLessThanOrEqual(viewport.bottom);
			// Let the native smooth scroll finish before returning to the QR code.
			const settled = previousTop === bounds.top;
			previousTop = bounds.top;
			expect(settled).toBe(true);
		}, { timeout: 3000 });
		await returnToTicket(canvasElement);
		expect(information).toHaveTextContent('1812 35th Street');
		expect(information).toHaveTextContent('Denver, CO 80216');
		expect(information).toHaveTextContent(
			'11, 12, 14 y 15 de diciembre de 2026',
		);
		expect(information).toHaveTextContent(
			'lado oeste del edificio, con acceso desde Brighton Blvd.',
		);
		expect(getAction(canvasElement, /google maps/i)).toHaveProperty(
			'href',
			'https://www.google.com/maps/dir/?api=1&destination=1812%2035th%20Street%2C%20Denver%2C%20CO%2080216',
		);
	},
};

export const PermissionUpdates: Story = {
	decorators: customerStoryDecorators({ controls: createPermissionControls }),
	play: async ({ canvasElement }) => {
		if (!renderedPermissionControls)
			throw new Error('Permission controls were not created');
		expect(
			canvasElement.querySelector('#changeRegistrationButton'),
		).toBeInTheDocument();
		expect(
			canvasElement.querySelector('#cancelRegistrationButton'),
		).toBeInTheDocument();

		renderedPermissionControls.updateRegistration({ ...renderedPermissionControls.registration$.value, hasCheckedIn: true });
		await waitFor(() => {
			expect(
				canvasElement.querySelector('#changeRegistrationButton'),
			).toBeNull();
			expect(
				canvasElement.querySelector('#cancelRegistrationButton'),
			).toBeNull();
		});

		renderedPermissionControls.updateRegistration({ ...renderedPermissionControls.registration$.value, hasCheckedIn: false });
		await waitFor(() =>
			expect(
				canvasElement.querySelector('#changeRegistrationButton'),
			).toBeInTheDocument(),
		);

		renderedPermissionControls.allowChangeRegistration.set(false);
		await waitFor(() =>
			expect(
				canvasElement.querySelector('#changeRegistrationButton'),
			).toBeNull(),
		);
		expect(
			canvasElement.querySelector('#cancelRegistrationButton'),
		).toBeInTheDocument();
	},
};
