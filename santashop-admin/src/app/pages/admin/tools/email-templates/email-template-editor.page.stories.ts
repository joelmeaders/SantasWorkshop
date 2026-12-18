import { AlertController, LoadingController } from '@santashop/core/ui';
import {
	applicationConfig,
	type Meta,
	type StoryObj,
} from '@storybook/angular-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { getDebugNode, type DebugElement } from '@angular/core';
import type { SaveEmailTemplateRevisionResponse } from '@santashop/models';
import {
	adminStoryDecorators,
	getAdminStoryComponent,
} from '../../../../../../../.storybook/admin/admin-story.providers';
import { EmailTemplateEditorPage } from './email-template-editor.page';
import { EmailTemplateService } from './email-template.service';

const meta = {
	title: 'Admin/Email Templates/Template Editor',
	component: EmailTemplateEditorPage,
	decorators: adminStoryDecorators({
		routeParams: { key: 'event-reminder-2026-en' },
	}),
	parameters: {
		docs: {
			description: {
				component:
					'Complete email-template editor with SES metadata, HTML, text fallback, runtime fields, live preview, test delivery, revisions, and publishing.',
			},
		},
	},
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		const component = getAdminStoryComponent<EmailTemplateEditorPage>(
			canvasElement,
			'admin-email-template-editor',
		);
		await expect(
			await canvas.findByText('Edit Email Template'),
		).toBeVisible();
		await expect(canvas.getByText('Revisions')).toBeVisible();
		await expect(canvas.getByText('Revision r3')).toBeVisible();
		const host = canvasElement.querySelector('admin-email-template-editor');
		if (!host) throw new Error('Email editor was not rendered');
		const service = (getDebugNode(host) as DebugElement).injector.get(
			EmailTemplateService,
		);
		const template = component.editor.currentTemplate();
		const revision = component.editor.revisions()[0];
		if (!template || !revision)
			throw new Error('Email revision fixture is missing');
		let finishSave!: () => void;
		const saved = new Promise<void>((resolve) => { finishSave = resolve; });
		service.saveEmailTemplateRevision =
			async (): Promise<SaveEmailTemplateRevisionResponse> => saved.then(() => ({
				template: {
					...template,
					currentRevisionId: 'revision-4',
					currentRevisionNumber: 4,
				},
				revision: { ...revision, id: 'revision-4', revisionNumber: 4 },
				html: component.editor.draft.html(),
			}));
		const dismiss = async (name: string, action: string): Promise<void> => {
			const prompt = await within(
				canvasElement.ownerDocument.body,
			).findByRole('alertdialog', { name });
			await userEvent.click(
				within(prompt).getByRole('button', { name: action }),
			);
			await waitFor(() => expect(prompt).not.toBeInTheDocument());
		};
		const saveButton = canvas.getByText('Save Revision');
		await waitFor(() => expect(saveButton).toBeEnabled());
		await userEvent.click(saveButton);
		const loading = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Saving revision…' });
		expect(within(loading).getByRole('status')).toBeVisible();
		finishSave();
		await dismiss('Saved', 'OK');
		expect(loading).not.toBeInTheDocument();
		expect(await canvas.findByText('Revision r4')).toBeVisible();
		const source = canvasElement.querySelector<HTMLElement>(
			'admin-email-template-code-editor',
		);
		const upload =
			canvasElement.querySelector<HTMLInputElement>('#templateImport');
		if (!source || !upload)
			throw new Error('Missing template editor or file input');
		const editor = within(source).getByRole('textbox');
		const draft = '<p>Imported {{firstName}}: {{dateTime}}</p>';
		const file = new File([draft], 'replacement.html', {
			type: 'text/html',
		});
		for (const action of ['Keep editing', 'Replace draft']) {
			await userEvent.upload(upload, file);
			await dismiss('Replace editor draft?', action);
			expect(upload).toHaveValue('');
			await waitFor(() =>
				expect(editor).toHaveTextContent(
					action === 'Keep editing' ? 'Hello {{firstName}}' : draft,
				),
			);
			expect(
				canvas.getByDisplayValue('event-reminder-2026-en'),
			).toBeVisible();
		}
		expect(service.publishEmailTemplate).not.toHaveBeenCalled();
		await component.editor.loadEditor();
		await waitFor(() =>
			expect(canvas.queryByText('Revision r4')).not.toBeInTheDocument(),
		);
		await expect(canvas.getByText('Revision r3')).toBeVisible();
	},
} satisfies Meta<EmailTemplateEditorPage>;

export default meta;
type Story = StoryObj<EmailTemplateEditorPage>;

export const PublishedReminder: Story = {
	decorators: [applicationConfig({ providers: [AlertController, LoadingController] })],
};

export const NewTemplate: Story = {
	decorators: adminStoryDecorators({ routeParams: {} }),
	play: async ({ canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		await expect(
			await canvas.findByText('Create Email Template'),
		).toBeVisible();
		await expect(
			canvas.getByText('Save your first revision to start history.'),
		).toBeVisible();
	},
};
