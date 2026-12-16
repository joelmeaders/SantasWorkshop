import {
	moduleMetadata,
	type Meta,
	type StoryObj,
} from '@storybook/angular-vite';
import { Component, getDebugNode, type DebugElement } from '@angular/core';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	customerStoryDecorators,
	getIonButton,
	storySlots,
} from '../../../../../../../.storybook/registration/customer-story.helpers';
import { BehaviorSubject, of } from 'rxjs';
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
	decorators: customerStoryDecorators(),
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

@Component({
	selector: 'app-storybook-live-appointments',
	imports: [ChangeDatetimeModalComponent],
	template:
		'<app-change-datetime-modal [currentSlot]="currentSlot" [availableSlots]="availability" />',
})
class LiveAppointmentsStoryComponent {
	public readonly currentSlot = storySlots[0];
	public readonly availability = new BehaviorSubject([...storySlots]);
}

export const AvailableAppointments: Story = {
	decorators: [moduleMetadata({ imports: [LiveAppointmentsStoryComponent] })],
	render: () => ({ template: '<app-storybook-live-appointments />' }),
	play: async ({ canvasElement }) => {
		const element = canvasElement.querySelector(
			'app-storybook-live-appointments',
		);
		if (!element) throw new Error('Live appointment host was not rendered');
		const host = (getDebugNode(element) as DebugElement)
			.componentInstance as LiveAppointmentsStoryComponent;
		const current = canvasElement.querySelector('[data-change-slot-id="sat-morning"]');
		const other = canvasElement.querySelector('[data-change-slot-id="sat-afternoon"]');
		expect(current).toHaveProperty('disabled', true);
		expect(other).toHaveProperty('disabled', false);
		expect(current).toHaveTextContent('28 spots');
		expect(other).toHaveTextContent('1 spot');
		const translate = (getDebugNode(element) as DebugElement).injector.get(TranslateService);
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
		host.availability.next([replacement]);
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

		host.availability.next([]);
		await waitFor(() =>
			expect(
				canvasElement.querySelector('[data-change-slot-id]'),
			).toBeNull(),
		);
		host.availability.next([...storySlots]);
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
		const cancel = getIonButton(canvasElement, /cancel/i);
		await userEvent.click(cancel);
		expect(cancel).toBeEnabled();
	},
};

export const AllOtherAppointmentsFull: Story = {
	render: () => ({
		props: {
			currentSlot: storySlots[0],
			availableSlots: of([storySlots[0]]),
		},
	}),
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(canvas.getByText(/all other spots are full/i)).toBeVisible();
		const facebook = getIonButton(canvasElement, /^\s*Facebook\s*$/);
		expect(facebook).toHaveAttribute(
			'href',
			'https://www.facebook.com/denversantaclausshop',
		);
		expect(facebook).toHaveAttribute('target', '_blank');
		expect(facebook).toHaveAttribute('rel', 'noopener noreferrer');
		expect(canvasElement.querySelector('ion-accordion-group')).toBeNull();
	},
};

export const AllOtherAppointmentsFullSpanish: Story = {
	...AllOtherAppointmentsFull,
	play: async ({ canvasElement }) => {
		const element = canvasElement.querySelector(
			'app-change-datetime-modal',
		);
		if (!element) throw new Error('Appointment modal was not rendered');
		const translate = (getDebugNode(element) as DebugElement).injector.get(
			TranslateService,
		);
		translate.use('es');
		await waitFor(() =>
			expect(
				within(canvasElement).getByText(
					/todos los demás cupos están llenos/i,
				),
			).toBeVisible(),
		);
		expect(getIonButton(canvasElement, /^\s*Facebook\s*$/)).toHaveAttribute(
			'target',
			'_blank',
		);
	},
};
