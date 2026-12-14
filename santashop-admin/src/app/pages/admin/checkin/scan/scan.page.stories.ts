import { ZXingScannerComponent } from '@zxing/ngx-scanner';
import { getDebugNode } from '@angular/core';
import { AlertController } from '@ionic/angular/standalone';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { AdminAlertController } from '../../../../shared/preferences/admin-overlays';
import {
	applicationConfig,
	type Meta,
	type StoryObj,
} from '@storybook/angular-vite';
import { expect, spyOn, userEvent, waitFor, within } from 'storybook/test';
import {
	adminAppearance,
	adminStoryDecorators,
	enterIonicStoryPage,
} from '../../../../../../../.storybook/admin/admin-story.providers';
import { ScanPage } from './scan.page';

const meta = {
	title: 'Admin/Check-In/Scan',
	component: ScanPage,
	decorators: adminStoryDecorators(),
	parameters: {
		docs: {
			description: {
				component:
					'Check-in entry screen. Camera access stays off until staff select it, and manual code entry remains available.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		const manualEntry = canvas.getByText(
			'Enter registration code manually',
		);
		const language =
			getDebugNode(manualEntry)?.injector.get(AdminLanguageService);
		if (!language) throw new Error('Missing staff language provider');
		const page = await enterIonicStoryPage<ScanPage>(
			canvasElement,
			'admin-scan',
		);
		const camera = spyOn(
			ZXingScannerComponent.prototype,
			'askForPermission',
		).mockResolvedValue(false);
		try {
			expect(manualEntry).toBeVisible();
			await userEvent.click(manualEntry);
			const dialog = await within(
				canvasElement.ownerDocument.body,
			).findByRole('alertdialog', { name: 'Enter registration code' });
			const entry = within(dialog);
			const input = await entry.findByRole('textbox');
			await waitFor(() => expect(dialog).toHaveFocus());
			await userEvent.type(input, 'ABC12345');
			expect(input).toHaveValue('ABC12345');
			await language.setLanguage('es');
			expect(
				await entry.findByText('Ingrese el código de inscripción'),
			).toBeVisible();
			expect(entry.getByRole('textbox')).toHaveValue('ABC12345');
			await userEvent.click(entry.getByText('Cancelar'));
			await waitFor(() => expect(dialog).not.toBeInTheDocument());
			await language.setLanguage('en');
			expect(camera).not.toHaveBeenCalled();
			expect(canvasElement.querySelector('zxing-scanner')).toBeNull();
			await userEvent.click(
				await canvas.findByText('Use camera scanner'),
			);
			await waitFor(() => expect(camera).toHaveBeenCalledOnce());
			expect(
				await canvas.findByText(/Allow camera access to scan/),
			).toBeVisible();
			expect(manualEntry).toBeVisible();
			await userEvent.click(canvas.getByText('Stop camera'));
			await waitFor(() =>
				expect(canvasElement.querySelector('zxing-scanner')).toBeNull(),
			);
			expect(canvas.getByText('Use camera scanner')).toBeVisible();
		} finally {
			camera.mockRestore();
			page.ionViewWillLeave();
			await canvasElement.ownerDocument
				.querySelector('ion-alert')
				?.dismiss();
			if (language.language() !== 'en') await language.setLanguage('en');
		}
	},
} satisfies Meta<typeof ScanPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ManualEntryReady: Story = {
	decorators: [
		applicationConfig({
			providers: [
				{ provide: AlertController, useExisting: AdminAlertController },
			],
		}),
	],
};

const english = 'Enter registration code manually';
const spanish = 'Ingresar código de inscripción manualmente';

export const EnglishLight: Story = adminAppearance('en', 'light', english);
export const EnglishDark: Story = adminAppearance('en', 'dark', english);
export const SpanishLight: Story = adminAppearance('es', 'light', spanish);
export const SpanishDark: Story = adminAppearance('es', 'dark', spanish);
