import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { provideCallables } from '../../../../../test-helpers';
import { EmailTemplateService } from './email-template.service';

it('keeps draft changes, test delivery, and publication scoped to their respective requests', async () => {
	const get = vi.fn(),
		revision = vi.fn(),
		save = vi.fn(),
		send = vi.fn(),
		publish = vi.fn(),
		remove = vi.fn();
	TestBed.configureTestingModule({
		providers: [
			provideCallables({
				callableGetEmailTemplate: get,
				callableGetEmailTemplateRevision: revision,
				callableSaveEmailTemplateRevision: save,
				callableSendTestEmailTemplate: send,
				callablePublishEmailTemplate: publish,
				callableDeleteEmailTemplate: remove,
			}),
		],
	});
	const service = TestBed.inject(EmailTemplateService);
	await fc.assert(
		fc.asyncProperty(
			fc.uuid(),
			fc.uuid(),
			fc.emailAddress(),
			async (key, revisionId, recipientEmail) => {
				vi.clearAllMocks();
				const target = { key, revisionId };
				const content = {
					key,
					deliveryProfile: 'registration-confirmation' as const,
					subjectPart: 'Hello {{firstName}}',
					html: '<p>Hello {{firstName}}</p>',
					fieldMappings: [],
				};
				const draft = {
					...content,
					displayName: key,
					awsTemplateName: key,
				};
				const test = { ...content, recipientEmail };
				for (const fn of [get, revision, save, send, publish])
					fn.mockResolvedValue({ data: target });
				await expect(service.getEmailTemplate(key)).resolves.toEqual(
					target,
				);
				await expect(
					service.getEmailTemplateRevision(target),
				).resolves.toEqual(target);
				await expect(
					service.saveEmailTemplateRevision(draft),
				).resolves.toEqual(target);
				await expect(
					service.sendTestEmailTemplate(test),
				).resolves.toEqual(target);
				expect(publish).not.toHaveBeenCalled();
				await expect(
					service.publishEmailTemplate(target),
				).resolves.toEqual(target);
				await service.deleteEmailTemplate(key);
				expect(get).toHaveBeenCalledExactlyOnceWith({ key });
				expect(revision).toHaveBeenCalledExactlyOnceWith(target);
				expect(save).toHaveBeenCalledExactlyOnceWith(draft);
				expect(send).toHaveBeenCalledExactlyOnceWith(test);
				expect(publish).toHaveBeenCalledExactlyOnceWith(target);
				expect(remove).toHaveBeenCalledExactlyOnceWith({ key });
			},
		),
		{ seed: 20261213, numRuns: 12 },
	);
});
