import type { Meta, StoryObj } from '@storybook/angular-vite';
import { expect, userEvent, within } from 'storybook/test';
import { getAction } from '../../../../../.storybook/registration/customer-story.helpers';
import {
	waitingStoryDecorators,
	type WaitingStoryOptions,
} from '../../../../../.storybook/registration/waiting-list-story.helpers';
import {
	OperationalNoticeComponent,
	type OperationalNoticeMode,
} from './operational-notice.component';
const meta = {
	title: 'Registration/Waiting List/Closure Overlays',
	component: OperationalNoticeComponent,
	parameters: { layout: 'fullscreen' },
} satisfies Meta<OperationalNoticeComponent>;
export default meta;
type Story = StoryObj<OperationalNoticeComponent>;
const fixture = (
	mode: OperationalNoticeMode,
	options: WaitingStoryOptions = {},
): Story => ({ args: { mode }, decorators: waitingStoryDecorators(options) });

type Play = NonNullable<Story['play']>;

async function enterEmail(canvasElement: HTMLElement): Promise<void> {
	await userEvent.click(getAction(canvasElement, /Sign in/i));
	await userEvent.type(await within(canvasElement).findByRole('textbox', { name: /email/i }), 'jordan@example.com');
}

const resetPassword: Play = async ({ canvasElement }) => {
	await enterEmail(canvasElement);
	const reset = getAction(canvasElement, /Forgot Password/i);
	await userEvent.click(reset);
	expect(await within(canvasElement).findByText('Password reset request received')).toBeVisible();
	reset.blur();
};

function signIn(mode: OperationalNoticeMode, result: 'success' | 'error' | 'pending'): Story {
	return {
		...fixture(mode, { currentUser: null, signInResult: result }),
		play: async ({ canvasElement }): Promise<void> => {
			const canvas = within(canvasElement);
			await enterEmail(canvasElement);
			await userEvent.type(canvas.getByLabelText(/password/i), crypto.randomUUID().slice(0, 13));
			const submit = getAction(canvasElement, /Sign in/i);
			await userEvent.click(submit);
			if (result === 'pending') expect(await canvas.findByRole('button', { name: /Signing in/i })).toBeDisabled();
			else if (result === 'error') expect(await canvas.findByText('The email or password is incorrect.')).toBeVisible();
			else expect(await canvas.findByText(/Join the waiting list for an email when more spots open/)).toBeVisible();
			submit.blur();
		},
	};
}

export const MaintenanceSignedOut: Story = fixture('maintenance', { currentUser: null, signInResult: 'success' });
export const MaintenanceEligible: Story = fixture('maintenance');
export const MaintenanceJoined: Story = fixture('maintenance', {
	state: { active: true, canJoin: false, reason: 'joined' },
});
export const MaintenanceIneligible: Story = fixture('maintenance', {
	state: { active: false, canJoin: false, reason: 'appointment-selected' },
});
export const MaintenanceUnavailableData: Story = fixture('maintenance', { readResult: 'error' });
export const MaintenanceLoading: Story = fixture('maintenance', { readResult: 'pending' });
export const MaintenanceFlagDisabled: Story = fixture('maintenance', {
	currentUser: null,
	waitingListSettings: { joiningEnabled: false, emailSendingEnabled: false },
});
export const MaintenanceSpanish: Story = fixture('maintenance', { language: 'es' });
export const MaintenanceSignIn: Story = signIn('maintenance', 'success');
export const MaintenanceSignInError: Story = signIn('maintenance', 'error');
export const MaintenanceSignInPending: Story = signIn('maintenance', 'pending');
export const MaintenancePasswordReset: Story = {
	...fixture('maintenance', { currentUser: null }),
	play: resetPassword,
};

export const WeatherSignedOut: Story = fixture('weather', { currentUser: null, signInResult: 'success' });
export const WeatherEligible: Story = fixture('weather');
export const WeatherJoined: Story = fixture('weather', {
	state: { active: true, canJoin: false, reason: 'joined' },
});
export const WeatherIneligible: Story = fixture('weather', {
	state: { active: false, canJoin: false, reason: 'appointment-selected' },
});
export const WeatherUnavailableData: Story = fixture('weather', { readResult: 'error' });
export const WeatherLoading: Story = fixture('weather', { readResult: 'pending' });
export const WeatherFlagDisabled: Story = fixture('weather', {
	currentUser: null,
	waitingListSettings: { joiningEnabled: false, emailSendingEnabled: false },
});
export const WeatherSpanish: Story = fixture('weather', { language: 'es' });
export const WeatherSignIn: Story = signIn('weather', 'success');
export const WeatherSignInError: Story = signIn('weather', 'error');
export const WeatherSignInPending: Story = signIn('weather', 'pending');
export const WeatherPasswordReset: Story = {
	...fixture('weather', { currentUser: null }),
	play: resetPassword,
};

export const RegistrationClosedSignedOut: Story = fixture('registration-closed', { currentUser: null, signInResult: 'success' });
export const RegistrationClosedEligible: Story = fixture('registration-closed');
export const RegistrationClosedJoined: Story = fixture('registration-closed', {
	state: { active: true, canJoin: false, reason: 'joined' },
});
export const RegistrationClosedIneligible: Story = fixture('registration-closed', {
	state: { active: false, canJoin: false, reason: 'appointment-selected' },
});
export const RegistrationClosedUnavailableData: Story = fixture('registration-closed', { readResult: 'error' });
export const RegistrationClosedLoading: Story = fixture('registration-closed', { readResult: 'pending' });
export const RegistrationClosedFlagDisabled: Story = fixture('registration-closed', {
	currentUser: null,
	waitingListSettings: { joiningEnabled: false, emailSendingEnabled: false },
});
export const RegistrationClosedSpanish: Story = fixture('registration-closed', { language: 'es' });
export const RegistrationClosedSignIn: Story = signIn('registration-closed', 'success');
export const RegistrationClosedSignInError: Story = signIn('registration-closed', 'error');
export const RegistrationClosedSignInPending: Story = signIn('registration-closed', 'pending');
export const RegistrationClosedPasswordReset: Story = {
	...fixture('registration-closed', { currentUser: null }),
	play: resetPassword,
};
