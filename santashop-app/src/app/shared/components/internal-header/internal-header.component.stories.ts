import { getDebugNode } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { customerStoryDecorators } from '../../../../../../.storybook/registration/customer-story.helpers';
import { InternalHeaderComponent } from './internal-header.component';

const present = fn();
const openMenu = fn(async () => ({ present }));

const meta = {
	title: 'Registration/Shell/Internal Header',
	component: InternalHeaderComponent,
	decorators: customerStoryDecorators({ popoverCreate: openMenu }),
	parameters: {
		docs: {
			description: {
				component:
					'The signed-in customer header shows identity and opens the account and help menu.',
			},
		},
	},
} satisfies Meta<InternalHeaderComponent>;

export default meta;
type Story = StoryObj<InternalHeaderComponent>;

export const SignedInCustomer: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(canvas.getByText('Jordan Garcia')).toBeVisible();
		const menu = canvasElement.querySelector('#menuButton');
		if (!menu) throw new Error('Missing account menu');
		expect(menu.shadowRoot?.querySelector('button')).toHaveAccessibleName(
			'Open account and help menu',
		);
		expect(menu.querySelector('ion-icon')).toHaveAttribute(
			'aria-hidden',
			'true',
		);
		const translate = getDebugNode(menu)?.injector.get(TranslateService);
		if (!translate) throw new Error('Missing customer language provider');
		const button = menu.shadowRoot?.querySelector('button');
		translate.use('es');
		await waitFor(() => expect(canvas.getByRole('img', { name: 'Logotipo con Santa Claus' })).toBeVisible());
		await waitFor(() => expect(button).toHaveAccessibleName('Abrir el menú de cuenta y ayuda'));
		translate.use('en');
		await waitFor(() => expect(button).toHaveAccessibleName('Open account and help menu'));
		expect(menu).toBeEnabled();
		await userEvent.click(menu);
		expect(openMenu).toHaveBeenCalledOnce();
		await waitFor(() => expect(present).toHaveBeenCalledOnce());
	},
};
