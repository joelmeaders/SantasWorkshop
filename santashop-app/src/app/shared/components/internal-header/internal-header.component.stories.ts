import { getDebugNode } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { ModalController, PopoverController } from '@santashop/core/ui';
import { applicationConfig, type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { customerStoryDecorators } from '../../../../../../.storybook/registration/customer-story.helpers';
import { InternalHeaderComponent } from './internal-header.component';

const meta = {
	title: 'Registration/Shell/Internal Header',
	component: InternalHeaderComponent,
	decorators: customerStoryDecorators(),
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
	decorators: [applicationConfig({ providers: [PopoverController, ModalController] })],
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(canvas.getByText('Jordan Garcia')).toBeVisible();
		const menu = canvasElement.querySelector('#menuButton');
		if (!menu) throw new Error('Missing account menu');
		expect(menu).toHaveAccessibleName(
			'Open account and help menu',
		);
		expect(menu.querySelector('.shop-icon')).toHaveAttribute(
			'aria-hidden',
			'true',
		);
		const translate = getDebugNode(menu)?.injector.get(TranslateService);
		if (!translate) throw new Error('Missing customer language provider');
		translate.use('es');
		await waitFor(() => expect(canvas.getByRole('img', { name: 'Logotipo con Santa Claus' })).toBeVisible());
		await waitFor(() => expect(menu).toHaveAccessibleName('Abrir el menú de cuenta y ayuda'));
		translate.use('en');
		await waitFor(() => expect(menu).toHaveAccessibleName('Open account and help menu'));
		expect(menu).toBeEnabled();
		await userEvent.click(menu);
		const body = within(canvasElement.ownerDocument.body);
		const account = await body.findByRole('dialog', { name: 'Open account and help menu' });
		await userEvent.click(within(account).getByRole('button', { name: 'Help' }));
		const help = await body.findByRole('dialog', { name: 'Help' });
		expect(account).not.toBeInTheDocument();
		const back = within(help).getByRole('button', { name: 'Go Back' });
		expect(help).toContainElement(document.activeElement as HTMLElement);
		await userEvent.click(back);
		await waitFor(() => expect(menu).toHaveFocus());
		expect(help).not.toBeInTheDocument();
		await userEvent.click(menu);
		await userEvent.click(await body.findByRole('button', { name: 'Help' }));
		const sheet = await body.findByRole('dialog', { name: 'Help' });
		const target = within(sheet).getByRole('heading', { name: 'Help' });
		const touch = (clientY: number): Touch => new Touch({ identifier: 1, target, clientY });
		await fireEvent.touchStart(target, { touches: [touch(20)] });
		await fireEvent.touchEnd(target, { changedTouches: [touch(150)] });
		await waitFor(() => expect(sheet).not.toBeInTheDocument());
		expect(menu).toHaveFocus();
	},
};
