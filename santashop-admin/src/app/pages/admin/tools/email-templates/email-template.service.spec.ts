import { TestBed } from '@angular/core/testing';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { EmailTemplateService } from './email-template.service';

describe('EmailTemplateService', () => {
	let service: EmailTemplateService;
	let functions: Mocked<FunctionsWrapper>;
	const callable = vi.fn();

	beforeEach(() => {
		callable.mockReset();
		functions = {
			callableWrapper: vi
				.fn()
				.mockName('FunctionsWrapper.callableWrapper')
				.mockReturnValue(callable),
		} as unknown as Mocked<FunctionsWrapper>;
		TestBed.configureTestingModule({
			providers: [
				EmailTemplateService,
				{ provide: FunctionsWrapper, useValue: functions },
			],
		});
		service = TestBed.inject(EmailTemplateService);
	});

	it('passes publish and test-email payloads unchanged', async () => {
		callable.mockResolvedValue({ data: { ok: true } });
		const publishRequest = {
			key: 'registration-2026',
			revisionId: 'rev-2',
		};
		const testRequest = {
			key: 'registration-2026',
			deliveryProfile: 'registration-confirmation' as const,
			recipientEmail: 'preview@example.com',
			subjectPart: 'Hello {{firstName}}',
			html: '<p>Hello {{firstName}}</p>',
			fieldMappings: [],
		};

		await service.publishEmailTemplate(publishRequest);
		await service.sendTestEmailTemplate(testRequest);

		expect(
			functions.callableWrapper.mock.calls.map(([name]) => name),
		).toEqual([
			'callablePublishEmailTemplate',
			'callableSendTestEmailTemplate',
		]);
		expect(callable.mock.calls.map(([payload]) => payload)).toEqual([
			publishRequest,
			testRequest,
		]);
	});
});
