import { signal } from '@angular/core';
import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { applicationConfig } from '@storybook/angular-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
	AppUpdatePromptComponent,
	AppUpdateService,
	type AppUpdateNotice,
} from '@santashop/core/customer';
import spanish from '../../../../assets/i18n/es.json';

const update = {
	notice: signal<AppUpdateNotice>('ready'),
	dismiss: fn(),
	reload: fn(),
};

const meta = {
	title: 'Registration/Controls/App Update Prompt',
	component: AppUpdatePromptComponent,
	parameters: {
		docs: {
			description: {
				component:
					'Accessible service-worker update notices let customers reload when a new version is ready or when the current version cannot continue safely.',
			},
		},
	},
	decorators: [
		applicationConfig({
			providers: [
				{
					provide: AppUpdateService,
					useValue: update,
				},
			],
		}),
	],
} satisfies Meta<AppUpdatePromptComponent>;

export default meta;
type Story = StoryObj<AppUpdatePromptComponent>;

export const UpdateReady: Story = {
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);
		const prompt = canvas.getByRole('status');

		expect(prompt).toHaveAttribute('aria-live', 'polite');
		expect(prompt).toHaveTextContent(/information you have not saved/i);
		const later = canvas.getByRole('button', { name: /not now/i });
		const refresh = canvas.getByRole('button', { name: /refresh page/i });
		await userEvent.click(later);
		expect(update.dismiss).toHaveBeenCalledOnce();
		expect(update.reload).not.toHaveBeenCalled();
		await userEvent.click(refresh);
		expect(update.reload).toHaveBeenCalledOnce();
		refresh.blur();
		expect(update.dismiss).toHaveBeenCalledOnce();
		try {
			update.notice.set('failed');
			expect(
				await canvas.findByText(/you can keep using the site/i),
			).toBeVisible();
			expect(later).toBeEnabled();
		} finally {
			update.notice.set('ready');
		}
		await canvas.findByText(/information you have not saved/i);
	},
};

export const ReloadRequired: Story = {
	decorators: [
		applicationConfig({
			providers: [
				{
					provide: AppUpdateService,
					useValue: { notice: signal('unrecoverable'), reload: fn() },
				},
			],
		}),
	],
	play: async ({ canvasElement }) => {
		const canvas = within(canvasElement);

		expect(canvas.getByRole('status')).toHaveTextContent(
			/please refresh to continue/i,
		);
		expect(canvas.getByRole('button')).toHaveAccessibleName('Refresh page');
	},
};

export const UpdateReadySpanish: Story = {
	args: {
		copy: {
			readyTitle: spanish.APP_UPDATE.READY_TITLE,
			readyMessage: spanish.APP_UPDATE.READY_MESSAGE,
			failedTitle: spanish.APP_UPDATE.FAILED_TITLE,
			failedMessage: spanish.APP_UPDATE.FAILED_MESSAGE,
			unrecoverableTitle: spanish.APP_UPDATE.UNRECOVERABLE_TITLE,
			unrecoverableMessage: spanish.APP_UPDATE.UNRECOVERABLE_MESSAGE,
			reloadLabel: spanish.APP_UPDATE.RELOAD,
			laterLabel: spanish.APP_UPDATE.LATER,
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		try {
			for (const state of ['ready', 'failed', 'unrecoverable'] as const) {
				update.notice.set(state);
				const key = state.toUpperCase() as 'READY' | 'FAILED' | 'UNRECOVERABLE';
				expect(await canvas.findByRole('heading', { name: spanish.APP_UPDATE[`${key}_TITLE`] })).toBeVisible();
				expect(canvas.getByRole('status')).toHaveTextContent(spanish.APP_UPDATE[`${key}_MESSAGE`]);
			}
		} finally {
			update.notice.set('ready');
		}
		await canvas.findByText(spanish.APP_UPDATE.READY_MESSAGE);
		await expect(
			canvas.getByRole('button', { name: spanish.APP_UPDATE.RELOAD }),
		).toBeVisible();
		await expect(
			canvas.getByRole('button', { name: spanish.APP_UPDATE.LATER }),
		).toBeVisible();
	},
};
