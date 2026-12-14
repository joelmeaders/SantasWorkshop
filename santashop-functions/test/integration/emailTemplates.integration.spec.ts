import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCallableRequest as request } from '../helpers/callable-context';
import { clearEmulatorData, getAdminApp, getFirestore } from '../helpers/admin-emulator';
import publish from '../../src/fn/callablePublishEmailTemplate';
import remove from '../../src/fn/callableDeleteEmailTemplate';
import save from '../../src/fn/callableSaveEmailTemplateRevision';
import read from '../../src/fn/callableGetEmailTemplate';

const send = vi.fn();
vi.mock('@aws-sdk/client-ses', async (original) => ({
	...(await original<typeof import('@aws-sdk/client-ses')>()),
	SESClient: class {
		public send = send;
	},
}));

describe.sequential('email template publication and deletion', () => {
	const admin = { roles: ['admin'] };
	const key = 'test-reminder';
	const template = request({ key }, admin);
	const draft = (subjectPart: string): ReturnType<typeof save> => save(request({
		key, subjectPart, html: '<p>' + subjectPart + '</p>', displayName: 'Reminder',
		deliveryProfile: 'event-reminder' as const, awsTemplateName: 'test-reminder', fieldMappings: [],
	}, admin));

	beforeEach(async () => {
		await clearEmulatorData();
		send.mockReset();
	});

	it('publishes the selected revision without replacing a draft saved during the SES request', async () => {
		const { revision } = await draft('Selected');
		send.mockImplementationOnce(() => draft('Newer'));
		const result = await publish(template);
		const latest = await read(template);
		for (const summary of [latest.template, result.template]) {
			expect(summary).toMatchObject({
				publishedRevisionId: revision.id, publishedRevisionNumber: 1, currentRevisionNumber: 2, subjectPart: 'Newer',
			});
		}
		expect(latest.currentHtml).toBe('<p>Newer</p>');
		expect(latest.revisions.map((item) => !!item.publishedOn)).toEqual([false, true]);
	});

	it('does not revive a deleted revision or publish it on a replacement template', async () => {
		const { revision } = await draft('Original');
		send.mockImplementationOnce(async () => {
			await remove(template);
			await draft('Replacement');
		});
		await expect(publish(template)).rejects.toMatchObject({ code: 'failed-precondition' });
		const latest = await read(template);
		expect(latest.template.publishedRevisionId).toBeUndefined();
		expect(latest.currentHtml).toBe('<p>Replacement</p>');
		expect(latest.revisions.map((item) => item.subjectPart)).toEqual(['Replacement']);
		expect((await getAdminApp().storage().bucket().file(revision.htmlStoragePath).exists())[0]).toBe(false);
	});

	it('removes all saved HTML and releases only a reservation still owned by this template', async () => {
		const first = await draft('First');
		const second = await draft('Second');
		const name = getFirestore().doc('emailTemplateNames/' + key);
		await name.set({ templateKey: 'different-key' });
		await remove(template);
		await expect(read(template)).rejects.toMatchObject({ code: 'not-found' });
		expect((await name.get()).data()).toEqual({ templateKey: 'different-key' });
		expect((await getFirestore().collection('emailTemplates/' + key + '/revisions').get()).empty).toBe(true);
		for (const { revision } of [first, second]) {
			expect((await getAdminApp().storage().bucket().file(revision.htmlStoragePath).exists())[0]).toBe(false);
		}
	});
});
