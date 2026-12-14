import { TestBed } from '@angular/core/testing';
import { provideCallables } from '../../../../../test-helpers';
import type { WaitingListCampaign } from '@santashop/models';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../../../../../../../test-helpers/vitest';
import { WaitingListPage } from './waiting-list.page';

describe('Waiting list campaigns', () => {
	const preview = vi.fn(),
		list = vi.fn(),
		start = vi.fn(),
		read = vi.fn(),
		resume = vi.fn();
	const endpoints = {
		previewWaitingListCampaign: preview,
		listWaitingListCampaigns: list,
		startWaitingListCampaign: start,
		getWaitingListCampaign: read,
		resumeWaitingListCampaign: resume,
	};
	const revisions = {
		en: { templateKey: 'notice-en', revisionId: 'r2' },
		es: { templateKey: 'notice-es', revisionId: 'r5' },
	};
	const emails = Object.entries(revisions).map(([language, revision]) => ({
		language,
		...revision,
	}));
	const queued: WaitingListCampaign = {
		id: 'a',
		status: 'queued',
		programYear: 2026,
		createdAt: '2026-12-01T12:00:00Z',
		updatedAt: '2026-12-01T12:00:00Z',
		memberCount: 8,
		accepted: 0,
		skipped: 0,
		failed: 0,
		uncertain: 0,
	};
	let page: WaitingListPage;
	beforeEach(() => {
		vi.useFakeTimers();
		vi.resetAllMocks();
		preview.mockResolvedValue({ data: { canSend: true, emails } });
		list.mockResolvedValue({ data: [] });
		TestBed.configureTestingModule({
			providers: [WaitingListPage, provideCallables(endpoints)],
		});
		page = TestBed.inject(WaitingListPage);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('starts only after confirmation with both reviewed languages and permission to send', async () => {
		start.mockResolvedValue({ data: queued });
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.boolean(),
				fc.shuffledSubarray(emails),
				async (canSend, confirmed, versions) => {
					preview.mockResolvedValue({
						data: { canSend, emails: versions },
					});
					start.mockClear();
					await page.reload();
					expect(page.confirmed()).toBe(false);
					page.confirmed.set(confirmed);
					await page.send();
					if (canSend && confirmed && versions.length === 2) {
						expect(start).toHaveBeenCalledExactlyOnceWith({
							mutationId: expect.any(String),
							revisions,
						});
						expect(page.confirmed()).toBe(false);
					} else expect(start).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261213,
				numRuns: 24,
				examples: [
					[true, true, [...emails].reverse()],
					[true, true, emails.slice(1)],
					[true, true, emails.slice(0, 1)],
					[true, false, emails],
					[false, true, emails],
				],
			},
		);
	});

	it('retains the request identity across a lost receipt and ignores overlapping sends', async () => {
		await page.reload();
		page.confirmed.set(true);
		start
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue({ data: queued });
		await page.send();
		expect(page.error()).toContain('could not start');
		const first = start.mock.calls[0][0];
		await Promise.all([page.send(), page.send(), page.reload()]);
		expect(start).toHaveBeenCalledTimes(2);
		expect(start).toHaveBeenLastCalledWith(first);
		expect(page.selected()).toEqual(queued);
		expect(page.error()).toBe('');
		expect(list).toHaveBeenCalledOnce();
		await page.reload();
		page.confirmed.set(true);
		await page.send();
		expect(start.mock.lastCall?.[0].mutationId).not.toBe(first.mutationId);
	});

	it('resumes interrupted campaigns immediately and active ones only after ten minutes without progress', () => {
		fc.assert(
			fc.property(fc.integer({ min: -1000, max: 1200000 }), (age) => {
				vi.setSystemTime(Date.parse(queued.updatedAt) + age);
				for (const status of [
					'queued',
					'running',
					'paused',
					'failed',
					'completed',
				] as const) {
					const expected = {
						queued: age > 600000,
						running: age > 600000,
						paused: true,
						failed: true,
						completed: false,
					};
					expect(page.canResume({ ...queued, status })).toBe(
						expected[status],
					);
				}
			}),
			{ examples: [[600000], [600001]], seed: 20261213, numRuns: 16 },
		);
	});

	it('recovers from failed loads and resumes, and stops polling at completion', async () => {
		await page.resume();
		expect(resume).not.toHaveBeenCalled();
		list.mockRejectedValueOnce(new Error('offline'));
		await page.reload();
		expect(page.error()).toContain('could not be loaded');
		const done = { ...queued, status: 'completed' };
		const paused = { ...queued, id: 'b', status: 'paused' };
		list.mockResolvedValue({ data: [done, paused] });
		await Promise.all([page.reload(), page.reload()]);
		expect(page.selected()).toEqual(paused);
		expect(list).toHaveBeenCalledTimes(2);
		resume
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue({ data: { ...paused, status: 'running' } });
		await page.resume();
		expect(page.error()).toContain('could not resume');
		await Promise.all([page.resume(), page.resume()]);
		expect(resume).toHaveBeenCalledTimes(2);
		expect(resume).toHaveBeenLastCalledWith({ campaignId: 'b' });
		read.mockResolvedValue({ data: { ...paused, status: 'completed' } });
		await vi.advanceTimersByTimeAsync(15000);
		expect(read).toHaveBeenCalledExactlyOnceWith({ campaignId: 'b' });
		expect(page.selected()?.status).toBe('completed');
	});

	it('does not report a late polling failure against a different campaign', async () => {
		const late = deferred<{ data: WaitingListCampaign }>();
		read.mockReturnValueOnce(late.promise);
		page.select(queued);
		await vi.advanceTimersByTimeAsync(5000);
		expect(read).toHaveBeenCalledExactlyOnceWith({ campaignId: 'a' });
		const selected = { ...queued, id: 'b', status: 'completed' as const };
		page.select(selected);
		late.reject(new Error('offline'));
		await vi.advanceTimersByTimeAsync(10000);
		expect(page.selected()).toEqual(selected);
		expect(page.error()).toBe('');
		expect(read).toHaveBeenCalledOnce();
	});

	it('ignores late status for a different selection and stops retrying a failed read', async () => {
		const late = deferred<{ data: WaitingListCampaign }>();
		read.mockReturnValueOnce(late.promise).mockRejectedValue(
			new Error('offline'),
		);
		page.select(queued);
		await vi.advanceTimersByTimeAsync(5000);
		const other = { ...queued, id: 'b' };
		page.select(other);
		late.resolve({ data: { ...queued, status: 'completed' } });
		await vi.advanceTimersByTimeAsync(15000);
		expect(page.selected()).toEqual(other);
		expect(read.mock.calls).toEqual([
			[{ campaignId: 'a' }],
			[{ campaignId: 'b' }],
		]);
		expect(page.error()).toContain('Reload');
	});
});
