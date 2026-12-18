import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { getDebugNode, type DebugElement } from '@angular/core';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	CUSTOMER_STORY_CONTROLS,
	customerStoryDecorators,
	getAction,
	storySlots,
} from '../../../../../../../.storybook/registration/customer-story.helpers';
import { TranslateService } from '@ngx-translate/core';
import { ChangeDatetimeModalComponent } from './change-datetime-modal.component';

const meta = {
	// Keep the seasonal fixtures valid even when the real event dates have passed.
	beforeEach: (): (() => void) => {
		const originalNow = Date.now;
		Date.now = (): number => 1_768_492_800_000;
		return (): void => {
			Date.now = originalNow;
		};
	},
	title: 'Registration/Appointments/Change Appointment Modal',
	component: ChangeDatetimeModalComponent,
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'The production modal groups live enabled appointments by day and marks the current selection.',
			},
		},
	},
} satisfies Meta<ChangeDatetimeModalComponent>;

export default meta;
type Story = StoryObj<ChangeDatetimeModalComponent>;

export const AvailableAppointments: Story = {
	decorators: customerStoryDecorators(),
	args: { currentSlot: storySlots[0] },
	play: async ({ canvasElement }) => {
		const element = canvasElement.querySelector('app-change-datetime-modal');
		if (!element) throw new Error('Appointment modal was not rendered');
		const { injector } = getDebugNode(element) as DebugElement;
		const { slots$ } = injector.get(CUSTOMER_STORY_CONTROLS);
		const current = canvasElement.querySelector('[data-change-slot-id="sat-morning"]');
		const other = canvasElement.querySelector('[data-change-slot-id="sat-afternoon"]');
		expect(current).toHaveProperty('disabled', true);
		expect(other).toHaveProperty('disabled', false);
		expect(current).toHaveTextContent('28 spots');
		expect(other).toHaveTextContent('1 spot');
		const translate = injector.get(TranslateService);
		translate.use('es');
		await waitFor(() => {
			expect(current).toHaveTextContent('Selección actual');
			expect(current).toHaveTextContent('28 cupos');
			expect(other).toHaveTextContent('1 cupo');
		});
		translate.use('en');

		const replacement = {
			...storySlots[0],
			id: 'replacement-slot',
			dateTime: new Date('2026-12-07T16:00:00.000Z'),
		};
		slots$.next([replacement]);
		await waitFor(() =>
			expect(
				canvasElement.querySelector(
					'[data-change-slot-id="replacement-slot"]',
				),
			).toBeInTheDocument(),
		);
		expect(
			canvasElement.querySelector('[data-change-slot-id="sat-morning"]'),
		).toBeNull();

		slots$.next([]);
		await waitFor(() =>
			expect(
				canvasElement.querySelector('[data-change-slot-id]'),
			).toBeNull(),
		);
		slots$.next([...storySlots]);
		await waitFor(() =>
			expect(
				canvasElement.querySelector(
					'[data-change-slot-id="sat-morning"]',
				),
			).toBeInTheDocument(),
		);
		const canvas = within(canvasElement);
		expect(canvas.getByText(/change date.*time/i)).toBeVisible();
		expect(
			canvas.getByText(/your current appointment stays booked/i),
		).toBeVisible();
		const cancel = getAction(canvasElement, /cancel/i);
		await userEvent.click(cancel);
		expect(cancel).toBeEnabled();
	},
};

export const AllOtherAppointmentsFull: Story = {
	decorators: customerStoryDecorators({ slots: [storySlots[0]] }),
	args: { currentSlot: storySlots[0] },
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(canvas.getByText(/all other spots are full/i)).toBeVisible();
		const facebook = getAction(canvasElement, /^\s*Facebook\s*$/);
		expect(facebook).toHaveAttribute(
			'href',
			'https://www.facebook.com/denversantaclausshop',
		);
		expect(facebook).toHaveAttribute('target', '_blank');
		expect(facebook).toHaveAttribute('rel', 'noopener noreferrer');
		expect(canvasElement.querySelector('.shop-accordion-group')).toBeNull();
	},
};

export const AllOtherAppointmentsFullSpanish: Story = {
	...AllOtherAppointmentsFull,
	decorators: customerStoryDecorators({ slots: [storySlots[0]], language: 'es' }),
	play: async ({ canvasElement }) => {
		expect(await within(canvasElement).findByText(/todos los demás cupos están llenos/i)).toBeVisible();
		expect(getAction(canvasElement, /^\s*Facebook\s*$/)).toHaveAttribute(
			'target',
			'_blank',
		);
	},
};
