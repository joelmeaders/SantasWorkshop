import { getDebugNode } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import {
	type Meta,
	type StoryObj,
} from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	customerStoryDecorators,
	getAction,
} from '../../../../../../.storybook/registration/customer-story.helpers';
import { HelpPage } from './help.page';

const meta = {
	title: 'Registration/Support/Help',
	component: HelpPage,
	decorators: customerStoryDecorators(),
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'Customer support contacts and answers shown from the account menu.',
			},
		},
	},
} satisfies Meta<HelpPage>;

export default meta;
type Story = StoryObj<HelpPage>;

export const HelpSheet: Story = {
	render: () => ({
		template: `
			<button type="button" (click)="sheet.showModal()">Open sheet</button>
			<dialog #sheet class="shop-modal help-sheet" aria-label="Help">
				<app-help class="shop-page" />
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
			expect(modal.querySelector('.shop-card')).not.toBeNull(),
		);
		const content = modal.querySelector(
			'.shop-content',
		) as HTMLElement;
		await waitFor(() =>
			expect(content.getBoundingClientRect().height).toBeGreaterThan(200),
		);
		await waitFor(() => {
			const card = modal.querySelector('.shop-card') as HTMLElement;
			expect(
				card.getBoundingClientRect().width /
					content.getBoundingClientRect().width,
			).toBeGreaterThan(0.8);
		});
		content.scrollTo(0, content.scrollHeight);
		expect(
			within(modal).getByRole('heading', { name: /need more help/i }),
		).toBeVisible();
		const contact = modal.querySelector('.help-contact') as HTMLElement;
		expect(contact.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			content.getBoundingClientRect().bottom,
		);
		content.scrollTo(0, 0);
	},
};

export const CustomerHelp: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const close = getAction(canvasElement, /go back/i);
		const translate = getDebugNode(close)?.injector.get(TranslateService);
		if (!translate) throw new Error('Missing Help translations');
		for (const [language, title, steps] of [
			[
				'es',
				'Ayuda',
				[
					'Cree su cuenta o inicie sesión',
					'Agregue a sus niños',
					'Elija una cita',
					'Revise y envíe',
					'Guarde su entrada',
				],
			],
			[
				'en',
				'Help',
				[
					'Create or sign in to your account',
					'Add your children',
					'Choose an appointment',
					'Review and submit',
					'Keep your ticket',
				],
			],
		] as const) {
			translate.use(language);
			expect(
				await canvas.findByRole('heading', { name: title, level: 1 }),
			).toBeVisible();
			expect(
				canvas
					.getAllByRole('listitem')
					.map((item) =>
						within(item)
							.getByRole('heading', { level: 3 })
							.textContent?.trim(),
					),
			).toEqual(steps);
			expect(canvas.getByText(/\bQR\b/)).toBeVisible();
			const contact = getAction(canvasElement, /facebook/i);
			expect(contact).toHaveAttribute('target', '_blank');
			expect(contact).toHaveAttribute('rel', 'noopener noreferrer');
			expect(contact).toHaveAttribute(
				'href',
				'https://www.facebook.com/denversantaclausshop/',
			);
		}
		expect(canvasElement.querySelector('[href$=".pdf"]')).toBeNull();
		await userEvent.click(close);
		expect(close).toBeEnabled();
	},
};
