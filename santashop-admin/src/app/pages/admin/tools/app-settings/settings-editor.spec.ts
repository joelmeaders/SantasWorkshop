import { TestBed } from '@angular/core/testing';
import { createDefaultPublicParameters } from '@santashop/models';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideCallables } from '../../../../../test-helpers';
import { WaitingListControls, PublicSettings } from './settings-editor';

describe('Owner settings', () => {
	const read = vi.fn(),
		publish = vi.fn(),
		readWaiting = vi.fn(),
		publishWaiting = vi.fn();
	const defaults = createDefaultPublicParameters();
	const current = { settings: defaults, etag: 'e1', version: '1' };
	beforeEach(() => {
		vi.resetAllMocks();
		read.mockResolvedValue({ data: current });
		TestBed.configureTestingModule({
			providers: [
				PublicSettings,
				WaitingListControls,
				provideCallables({
					readPublicParametersSettings: read,
					publishPublicParametersSettings: publish,
					readWaitingListSettings: readWaiting,
					publishWaitingListSettings: publishWaiting,
				}),
			],
		});
	});

	it('publishes the entire draft with the latest acknowledged version, once per edit', async () => {
		const editor = TestBed.inject(PublicSettings);
		await editor.publish();
		const pending = editor.reload();
		expect(editor.form.disabled).toBe(true);
		await Promise.all([editor.reload(), editor.publish(), pending]);
		expect(read).toHaveBeenCalledExactlyOnceWith({});
		expect(editor.form.enabled).toBe(true);
		await editor.publish();
		expect(publish).not.toHaveBeenCalled();
		let etag = current.etag;
		await fc.assert(
			fc.asyncProperty(
				fc.string(),
				fc.uuid(),
				async (messageEs, next) => {
					const settings = { ...defaults, messageEs };
					editor.form.controls.messageEs.setValue(messageEs);
					editor.form.markAsDirty();
					publish
						.mockClear()
						.mockResolvedValue({
							data: { settings, etag: next, version: '2' },
						});
					await Promise.all([editor.publish(), editor.publish()]);
					expect(publish).toHaveBeenCalledExactlyOnceWith({
						settings,
						expectedEtag: etag,
					});
					expect(editor.form.pristine).toBe(true);
					expect(editor.status()).toBe('Published version 2.');
					etag = next;
				},
			),
			{ seed: 20261213, numRuns: 12 },
		);
	});

	it.each(['functions/aborted', 'functions/unavailable'])(
		'preserves pending changes after %s and a malformed read until a successful reload',
		async (code) => {
			const editor = TestBed.inject(PublicSettings);
			await editor.reload();
			editor.form.patchValue({
				messageEn: 'Unsaved',
				admin: { checkinEnabled: false },
			});
			editor.form.markAsDirty();
			const draft = editor.form.getRawValue();
			publish.mockRejectedValue(
				Object.assign(new Error('Unavailable'), { code }),
			);
			read.mockResolvedValueOnce({
				data: { settings: {}, etag: 'invalid', version: 'bad' },
			});
			for (const request of [() => editor.publish(), () => editor.reload()]) {
				await request();
				expect(editor.form.getRawValue()).toEqual(draft);
				expect(editor.version()).toBe('1');
				expect(editor.form.dirty).toBe(true);
				expect(editor.error()).not.toBe('');
				expect(editor.busy()).toBe(false);
			}
			await editor.reload();
			expect(editor.form.pristine).toBe(true);
			expect(editor.form.getRawValue()).toEqual(defaults);
		},
	);

	it('publishes waiting-list membership and email consent independently, preserving unconfirmed changes', async () => {
		const editor = TestBed.inject(WaitingListControls);
		readWaiting.mockRejectedValueOnce(new Error('offline'));
		await editor.reload();
		expect(editor.loaded()).toBe(false);
		expect(editor.error()).toContain('could not be loaded');
		await editor.publish();
		expect(publishWaiting).not.toHaveBeenCalled();
		const flags = fc.record({
			joiningEnabled: fc.boolean(),
			emailSendingEnabled: fc.boolean(),
		});
		await fc.assert(
			fc.asyncProperty(flags, fc.uuid(), async (settings, etag) => {
				const initial = {
					joiningEnabled: false,
					emailSendingEnabled: false,
				};
				readWaiting.mockResolvedValue({
					data: { settings: initial, etag },
				});
				publishWaiting
					.mockClear()
					.mockRejectedValueOnce(new Error('conflict'))
					.mockResolvedValue({ data: { settings, etag: 'next' } });
				await editor.reload();
				expect(editor.form.getRawValue()).toEqual(initial);
				await editor.publish();
				expect(publishWaiting).not.toHaveBeenCalled();
				editor.form.setValue(settings);
				editor.form.markAsDirty();
				await Promise.all([
					editor.publish(),
					editor.publish(),
					editor.reload(),
				]);
				expect(publishWaiting).toHaveBeenCalledExactlyOnceWith({
					settings,
					expectedEtag: etag,
				});
				expect(editor.form.getRawValue()).toEqual(settings);
				expect(editor.form.enabled && editor.form.dirty).toBe(true);
				expect(editor.saved()).toBe(false);
				expect(editor.error()).toContain('not confirmed');
				await editor.publish();
				expect(editor.saved()).toBe(true);
				expect(editor.form.pristine).toBe(true);
				expect(editor.error()).toBe('');
			}),
			{ seed: 20261213, numRuns: 12 },
		);
	});
});
