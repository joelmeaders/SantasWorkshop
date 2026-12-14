import { getDebugNode } from '@angular/core';
import { ModalController } from '@ionic/angular/standalone';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { customerStoryDecorators } from '../../../../../.storybook/registration/customer-story.helpers';
import { SignUpPage } from './sign-up.page';

const meta = {
	title: 'Registration/Account/Create Account',
	component: SignUpPage,
	decorators: customerStoryDecorators({
		createAccountEnabled: true,
		currentUser: null,
	}),
	parameters: {
		layout: 'fullscreen',
		docs: {
			description: {
				component:
					'The complete customer account form, including referral, newsletter, and legal consent controls.',
			},
		},
	},
} satisfies Meta<SignUpPage>;

export default meta;
type Story = StoryObj<SignUpPage>;

export const RegistrationOpen: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		expect(canvas.getByText(/set up your account/i)).toBeVisible();
		const referral = canvas.getByRole('button', {
			name: /how did you hear.*required/i,
		});
		const modal = getDebugNode(referral)?.injector.get(ModalController);
		if (!modal) throw new Error('Missing signup overlay provider');
		for (const [index, button] of [
			referral,
			canvas.getByRole('button', { name: 'Terms and Conditions' }),
			canvas.getByRole('button', { name: 'Privacy Policy' }),
		].entries()) {
			expect(button).toHaveAttribute('aria-haspopup', 'dialog');
			button.focus({ preventScroll: true });
			await userEvent.keyboard('{Enter}');
			expect(modal.create).toHaveBeenCalledTimes(index + 1);
		}
		const legal = canvasElement.querySelector(
			'#legalCheckbox',
		) as HTMLIonCheckboxElement;
		await userEvent.click(legal);
		await waitFor(() => expect(legal).toBeChecked());
		expect(canvasElement.querySelector('#submitButton')).toBeDisabled();
		const input = canvasElement.querySelector(
			'#password input',
		) as HTMLInputElement;
		await userEvent.type(input, ' winter-pass-2026 ');
		const content = canvasElement.querySelector('ion-content');
		if (!content) throw new Error('Missing signup content');
		const { scrollTop } = await content.getScrollElement();
		const language = canvas.getByRole('switch', {
			name: /switch language/i,
		});
		for (const [show, hide] of [
			['Mostrar contraseña', 'Ocultar contraseña'],
			['Show password', 'Hide password'],
		]) {
			await userEvent.click(language);
			await userEvent.click(
				await canvas.findByRole('button', { name: show }),
			);
			await waitFor(() => expect(input).toHaveAttribute('type', 'text'));
			expect(input).toHaveValue(' winter-pass-2026 ');
			await userEvent.click(canvas.getByRole('button', { name: hide }));
			await waitFor(() =>
				expect(input).toHaveAttribute('type', 'password'),
			);
		}
		expect(canvasElement.querySelector('#password2')).toBeNull();
		await content.scrollToPoint(0, scrollTop, 0);
		await userEvent.clear(input);
		input.blur();
		await waitFor(() =>
			expect(canvas.getByText(/this field is required/i)).toBeVisible(),
		);
		input.focus();
	},
};
