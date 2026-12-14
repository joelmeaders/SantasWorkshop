import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideCallables } from '../../../../../test-helpers';
import { EmailTemplatesPage } from './email-templates.page';
import { describe, expect, it, vi } from 'vitest';
import type { EmailTemplateSummary } from '@santashop/models';
import { currentDeliveryTemplateKeys } from './email-template-status';

const template = (
	key: string,
	overrides: Partial<EmailTemplateSummary> = {},
): EmailTemplateSummary => ({
	key,
	deliveryProfile: 'registration-confirmation',
	displayName: key,
	subjectPart: '',
	awsTemplateName: key,
	fieldMappings: [],
	createdOn: new Date('2026-01-01'),
	updatedOn: new Date('2026-11-11'),
	publishedRevisionId: 'r1',
	publishedOn: new Date('2026-11-10'),
	...overrides,
});

describe('currentDeliveryTemplateKeys', () => {
	it('selects the newest publication per language and profile in any listing order', async () => {
		const list = vi.fn(),
			navigate = vi.fn();
		TestBed.configureTestingModule({
			providers: [
				EmailTemplatesPage,
				provideCallables({ callableListEmailTemplates: list }),
				{ provide: Router, useValue: { navigate } },
			],
		});
		const page = TestBed.inject(EmailTemplatesPage);
		const items = [
			template('old', { publishedOn: new Date('2026-10-01') }),
			template('current'),
			template('draft', { publishedRevisionId: undefined }),
			template('spanish', { language: 'es' }),
			template('reminder', { deliveryProfile: 'event-reminder' }),
			template('capacity', { deliveryProfile: 'waiting-list-capacity' }),
			template('cancel', {
				deliveryProfile: 'registration-cancellation',
			}),
		];
		await fc.assert(
			fc.asyncProperty(
				fc.shuffledSubarray(items, { minLength: items.length }),
				async (data) => {
					list.mockResolvedValue({ data });
					await page.ionViewWillEnter();
					expect(page.isLoading()).toBe(false);
					expect(page.currentKeys()).toEqual(
						new Set([
							'current',
							'spanish',
							'reminder',
							'capacity',
							'cancel',
						]),
					);
					expect(
						items.map((item) => page.deliveryStateLabel(item)),
					).toEqual([
						'Older published',
						'Current delivery',
						'Draft only',
						...Array(4).fill('Current delivery'),
					]);
				},
			),
			{ seed: 20261213, numRuns: 12 },
		);
		expect(
			items.slice(3).map((item) => page.deliveryProfileLabel(item)),
		).toEqual([
			'Registration confirmation',
			'Event reminder',
			'Waiting list capacity',
			'Registration cancellation',
		]);
		await page.openTemplate('spanish');
		await page.createTemplate();
		expect(navigate.mock.calls).toEqual([
			[['/admin/email-templates', 'spanish']],
			[['/admin/email-templates/create']],
		]);
	});
	it('uses key ties, legacy English, and updatedOn fallback consistently with delivery', () => {
		expect([
			...currentDeliveryTemplateKeys([
				template('z', { language: 'en', publishedOn: false }),
				template('a', { publishedOn: false }),
			]),
		]).toEqual(['a']);
	});
	it('preserves millisecond differences in both Firestore timestamp encodings', () => {
		fc.assert(
			fc.property(fc.integer({ min: 1, max: 999 }), (ms) => {
				const older = template('a-old', {
					publishedOn: { _seconds: 100 } as unknown as Date,
				});
				const newer = template('z-new', {
					publishedOn: {
						seconds: 100,
						nanoseconds: ms * 1000000,
					} as unknown as Date,
				});
				expect([
					...currentDeliveryTemplateKeys([older, newer]),
				]).toEqual(['z-new']);
			}),
			{ seed: 20261213, numRuns: 16 },
		);
	});
});
