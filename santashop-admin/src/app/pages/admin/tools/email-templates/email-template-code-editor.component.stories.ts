import { type Meta, type StoryObj } from '@storybook/angular-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { adminStoryDecorators } from '../../../../../../../.storybook/admin/admin-story.providers';
import { EmailTemplateCodeEditorComponent } from './email-template-code-editor.component';

const meta = {
	title: 'Admin/Email Templates/HTML Code Editor',
	component: EmailTemplateCodeEditorComponent,
	decorators: adminStoryDecorators(),
	args: {
		valueChange: fn(),
		value: '<h1>Hello {{firstName}}</h1>\n<p>Your visit is {{dateTime}}.</p>',
	},
	parameters: {
		docs: {
			description: {
				component:
					'CodeMirror HTML editor used for email-template source. It supports line wrapping and emits each document change.',
			},
		},
	},
	play: async ({ args, canvasElement }): Promise<void> => {
		const canvas = within(canvasElement);
		const editor = await canvas.findByRole('textbox');
		await expect(editor).toHaveTextContent('Hello {{firstName}}');
		await userEvent.click(editor);
		await userEvent.keyboard('{Control>}a{/Control}');
		await userEvent.paste('<p>Edited</p>');
		await waitFor(() =>
			expect(args.valueChange).toHaveBeenCalledWith('<p>Edited</p>'),
		);
		expect(editor).toHaveTextContent('<p>Edited</p>');
		await userEvent.keyboard('{Control>}z{/Control}');
		await waitFor(() =>
			expect(args.valueChange).toHaveBeenLastCalledWith(args.value),
		);
		await userEvent.keyboard('{Control>}{Home}{/Control}{End}');
	},
} satisfies Meta<EmailTemplateCodeEditorComponent>;

export default meta;
type Story = StoryObj<EmailTemplateCodeEditorComponent>;

export const ReminderMarkup: Story = {};
