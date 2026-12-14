import type { CheckInTimingSnapshot } from '@santashop/models';
import { LOAD_CHECK_IN_TIMING } from './check-in-timing.component';
import {
	applicationConfig,
	type Meta,
	type StoryObj,
} from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import {
	adminStoryDecorators,
	getAdminStoryFixtures,
} from '../../../../../../../.storybook/admin/admin-story.providers';
import { CheckInPage } from './check-in.page';

const meta = {
	title: 'Admin/Reports/Check-In Statistics',
	component: CheckInPage,
	decorators: adminStoryDecorators(),
	parameters: {
		docs: {
			description: {
				component:
					'Yearly check-in totals and hourly charts for customers, children, pre-registrations, on-site registrations, and edited registrations.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole('heading', {
				name: 'Shoppers',
			}),
		).toBeVisible();
		await expect(
			canvas.getByRole('heading', { name: 'Children' }),
		).toBeVisible();
		await expect(
			canvas.getByRole('heading', {
				name: 'Registered Ahead',
			}),
		).toBeVisible();
		expect(canvas.getByRole('img', { name: /Shopper Check-Ins.*10am 18.*11am 22/ })).toBeVisible();
		await userEvent.click(canvas.getByText(/Show children|Show shoppers/));
		expect(await canvas.findByRole('img', { name: /Children.*10am 37.*11am 43/ })).toBeVisible();
		expect(canvas.queryByRole('img', { name: /^Shopper Check-Ins/ })).toBeNull();
		const fixtures = getAdminStoryFixtures(canvasElement);
		const loadedStats = fixtures.checkInStats$.value;
		fixtures.checkInStats$.next(undefined);
		await expect(
			await canvas.findByText(
				'No check-ins have been recorded for this year.',
			),
		).toBeVisible();
		await expect(
			canvas.getByRole('heading', {
				name: 'Scheduled vs. actual check-in',
			}),
		).toBeVisible();
		fixtures.checkInStats$.next(loadedStats);
		await expect(
			await canvas.findByRole('heading', {
				name: 'Shoppers',
			}),
		).toBeVisible();
		await waitFor(() =>
			expect(
				canvas.queryByText(
					'No check-ins have been recorded for this year.',
				),
			).not.toBeInTheDocument(),
		);
	},
} satisfies Meta<typeof CheckInPage>;

export default meta;
type Story = StoryObj<typeof meta>;

const emptyTiming = applicationConfig({
	providers: [
		{
			provide: LOAD_CHECK_IN_TIMING,
			useValue: async (): Promise<null> => null,
		},
	],
});

export const CurrentSeason: Story = { decorators: [emptyTiming] };

export const NoCheckInsYet: Story = {
	decorators: [...adminStoryDecorators({ emptyStats: true }), emptyTiming],
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText(
				'No check-ins have been recorded for this year.',
			),
		).toBeVisible();
		await expect(
			await canvas.findByText('No overnight report is available yet.'),
		).toBeVisible();
		await userEvent.click(canvas.getByText('Refresh report'));
	},
};

export const ScheduledVsActual: Story = {
	decorators: [
		applicationConfig({
			providers: [
				{
					provide: LOAD_CHECK_IN_TIMING,
					useValue: async (): Promise<CheckInTimingSnapshot> => ({
						calculatedAt: '2026-12-13T06:59:00.000Z',
						paired: 96,
						walkIns: 12,
						unpaired: 4,
						buckets: [10, 20, 40, 16, 10],
						days: [
							{
								date: '2026-12-11',
								paired: 50,
								early: 15,
								onTime: 20,
								late: 15,
								meanMinutes: -2.5,
							},
							{
								date: '2026-12-12',
								paired: 46,
								early: 15,
								onTime: 20,
								late: 11,
								meanMinutes: 4.3,
							},
						],
					}),
				},
			],
		}),
	],
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByRole('heading', {
				name: 'Arrival timing for matched check-ins',
			}),
		).toBeVisible();
		await expect(canvas.getByText('96')).toBeVisible();
		await expect(canvas.getByText(/Last calculated/)).toBeVisible();
		const shoppers = canvas.getByRole('heading', {
			name: 'Shopper Check-Ins',
		});
		const timing = canvas.getByRole('heading', {
			name: 'Scheduled vs. actual check-in',
		});
		const details = canvas.getByRole('heading', { name: 'Report details' });
		await expect(
			shoppers.compareDocumentPosition(timing) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		await expect(
			timing.compareDocumentPosition(details) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	},
};
