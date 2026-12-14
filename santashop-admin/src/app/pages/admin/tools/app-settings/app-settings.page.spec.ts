import { TestBed } from '@angular/core/testing';
import { createDefaultPublicParameters } from '@santashop/models';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideCallables } from '../../../../../test-helpers';
import { AppSettingsPage } from './app-settings.page';
import { WaitingListSettingsComponent } from './waiting-list-settings.component';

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
				AppSettingsPage,
				WaitingListSettingsComponent,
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
		const page = TestBed.inject(AppSettingsPage);
		await page.publish();
		const pending = page.reload();
		expect(page.form.disabled).toBe(true);
		await Promise.all([page.reload(), page.publish(), pending]);
		expect(read).toHaveBeenCalledExactlyOnceWith({});
		expect(page.form.enabled).toBe(true);
		await page.publish();
		expect(publish).not.toHaveBeenCalled();
		let etag = current.etag;
		await fc.assert(
			fc.asyncProperty(
				fc.string(),
				fc.uuid(),
				async (messageEs, next) => {
					const settings = { ...defaults, messageEs };
					page.form.controls.messageEs.setValue(messageEs);
					page.form.markAsDirty();
					publish
						.mockClear()
						.mockResolvedValue({
							data: { settings, etag: next, version: '2' },
						});
					await Promise.all([page.publish(), page.publish()]);
					expect(publish).toHaveBeenCalledExactlyOnceWith({
						settings,
						expectedEtag: etag,
					});
					expect(page.form.pristine).toBe(true);
					expect(page.status()).toBe('Published version 2.');
					etag = next;
				},
			),
			{ seed: 20261213, numRuns: 12 },
		);
	});

	it.each(['functions/aborted', 'functions/unavailable'])(
		'preserves pending changes after %s and a malformed read until a successful reload',
		async (code) => {
			const page = TestBed.inject(AppSettingsPage);
			await page.reload();
			page.form.patchValue({
				messageEn: 'Unsaved',
				admin: { checkinEnabled: false },
			});
			page.form.markAsDirty();
			const draft = page.form.getRawValue();
			publish.mockRejectedValue(
				Object.assign(new Error('Unavailable'), { code }),
			);
			read.mockResolvedValueOnce({
				data: { settings: {}, etag: 'invalid', version: 'bad' },
			});
			for (const request of [() => page.publish(), () => page.reload()]) {
				await request();
				expect(page.form.getRawValue()).toEqual(draft);
				expect(page.version()).toBe('1');
				expect(page.form.dirty).toBe(true);
				expect(page.error()).not.toBe('');
				expect(page.busy()).toBe(false);
			}
			await page.reload();
			expect(page.form.pristine).toBe(true);
			expect(page.form.getRawValue()).toEqual(defaults);
		},
	);

	it('publishes waiting-list membership and email consent independently, preserving unconfirmed changes', async () => {
		const page = TestBed.inject(WaitingListSettingsComponent);
		readWaiting.mockRejectedValueOnce(new Error('offline'));
		await page.reload();
		expect(page.loaded()).toBe(false);
		expect(page.error()).toContain('could not be loaded');
		await page.publish();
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
				await page.reload();
				expect(page.form.getRawValue()).toEqual(initial);
				await page.publish();
				expect(publishWaiting).not.toHaveBeenCalled();
				page.form.setValue(settings);
				page.form.markAsDirty();
				await Promise.all([
					page.publish(),
					page.publish(),
					page.reload(),
				]);
				expect(publishWaiting).toHaveBeenCalledExactlyOnceWith({
					settings,
					expectedEtag: etag,
				});
				expect(page.form.getRawValue()).toEqual(settings);
				expect(page.form.enabled && page.form.dirty).toBe(true);
				expect(page.saved()).toBe(false);
				expect(page.error()).toContain('not confirmed');
				await page.publish();
				expect(page.saved()).toBe(true);
				expect(page.form.pristine).toBe(true);
				expect(page.error()).toBe('');
			}),
			{ seed: 20261213, numRuns: 12 },
		);
	});
});
