import { ModalController } from '@santashop/core/ui';
import { getDebugNode } from '@angular/core';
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
		for (const name of ['First Name', 'Last Name', 'Zip Code', 'Email', 'Password']) {
			expect(canvas.getByLabelText(name, { selector: 'input' })).toBeRequired();
		}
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
		) as HTMLInputElement;
		expect(legal).toHaveAccessibleName(/Terms and Conditions.*Privacy Policy/i);
		await userEvent.click(legal);
		await waitFor(() => expect(legal).toBeChecked());
		expect(canvasElement.querySelector('#submitButton')).toBeDisabled();
		const input = canvasElement.querySelector(
			'#password',
		) as HTMLInputElement;
		const content = canvasElement.querySelector<HTMLElement>('.shop-content');
		if (!content) throw new Error('Missing signup content');
		const { scrollTop } = content;
		await userEvent.type(input, ' winter-pass-2026 ');
		const language = canvas.getByRole('switch', {
			name: /switch language/i,
		});
		for (const [show, hide] of [
			['Mostrar contraseña', 'Ocultar contraseña'],
			['Show password', 'Hide password'],
		]) {
			await userEvent.click(language);
			await waitFor(() => expect(legal).toHaveAccessibleName(show === 'Mostrar contraseña'
				? /Términos y Condiciones.*Política de Privacidad/i
				: /Terms and Conditions.*Privacy Policy/i));
			expect(legal).toBeChecked();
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
		await userEvent.clear(input);
		input.blur();
		await waitFor(() =>
			expect(input).toHaveAccessibleDescription(/this field is required/i),
		);
		expect(input).toBeInvalid();
		// The required message changes the scrollable height. Restore the original viewport after it renders.
		content.scrollTo(0, scrollTop);
		input.focus();
	},
};
