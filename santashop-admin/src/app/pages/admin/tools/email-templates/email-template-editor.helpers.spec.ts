import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	extractHandlebarsFieldNames as fields,
	mergeTemplateFieldDefinitions as merge,
	renderEmailTemplatePreview as preview,
} from './email-template-editor.helpers';

const sample = (
	name: string,
	sampleValue: string,
): { name: string; mapping: string; sampleValue: string } => ({
	name,
	mapping: name,
	sampleValue,
});
const path = fc.stringMatching(/^[a-z]{1,8}(\.[a-z]{1,8}){0,2}$/);

describe('email template editor helpers', () => {
	it('discovers unique fields in encounter order and ignores block syntax', () => {
		fc.assert(
			fc.property(
				fc.array(path, { minLength: 1, maxLength: 10 }),
				(names) => {
					const tokens = names
						.map((name) => '{{ ' + name + ' }}')
						.join(' ');
					expect(
						fields('{{#if visible}}' + tokens + tokens + '{{/if}}'),
					).toEqual([...new Set(names)]);
				},
			),
			{
				seed: 20261213,
				examples: [
					[['firstName', 'recipient.firstName', 'firstName']],
					[['qrCodeUrl']],
					[['code']],
				],
			},
		);
	});
	it('merges subject and body placeholders without replacing configured values', () => {
		const event = {
			...sample('eventName', 'Toy Drive'),
			mapping: 'event.title',
			description: 'The event title',
		};
		const body =
			'<img alt="Guest QR code" src="{{qrCodeUrl}}"><p>{{recipient.firstName}}</p>';
		expect(merge(body, 'Welcome {{eventName}}', [event])).toEqual([
			sample('qrCodeUrl', 'https://example.com/qr-code.png'),
			sample('recipient.firstName', 'Sample First Name'),
			event,
		]);
	});
	it('renders nested samples, raw text and empty QR values without compiling them', () => {
		fc.assert(
			fc.property(fc.string(), fc.string(), (first, last) => {
				const values = [
					sample('recipient.firstName', 'Buddy'),
					sample('firstName', first),
					sample('contact.lastName', last),
					sample('qrCodeUrl', ''),
				];
				expect(
					preview(
						'<p>{{firstName}} / {{contact.lastName}}</p><img src="{{qrCodeUrl}}">',
						values,
					),
				).toBe('<p>' + first + ' / ' + last + '</p><img src="">');
			}),
			{
				seed: 20261213,
				examples: [
					['Fallback', 'Elf'],
					['<Buddy & friends>', ''],
				],
			},
		);
	});
	it('rejects blocks, raw interpolation and unmatched delimiters anywhere in a draft', () => {
		const invalid = [
			'{{#if firstName}}{{#unless code}}Code pending{{else}}Code: {{code}}{{/unless}}{{else}}No name{{/if}}',
			'{{#if firstName}}Name{{else if code}}Code: {{& code}}{{else}}Empty{{/if}}',
			'{{#if firstName}}',
			'{{#each firstName}}{{this}}{{/each}}',
			'{{{firstName}}}',
			'{{& firstName}}',
			'{{firstName}}}',
			'}}',
			'{{',
			'{{firstName}}}}',
			'{{recipient.constructor}}',
		];
		const error =
			'<pre>Only plain Handlebars placeholders like {{field}} are supported.</pre>';
		fc.assert(
			fc.property(path, (name) => {
				for (const token of invalid) {
					const html = '<p>{{' + name + '}}</p>' + token;
					expect(
						preview(html, [
							sample('firstName', 'Buddy'),
							sample('code', '<ABC>'),
						]),
					).toContain(error);
				}
			}),
			{ seed: 20261213, numRuns: 10 },
		);
	});
});
