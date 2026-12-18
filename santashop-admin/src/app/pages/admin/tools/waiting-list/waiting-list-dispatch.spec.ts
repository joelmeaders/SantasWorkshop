import { TestBed } from '@angular/core/testing';
import { provideCallables } from '../../../../../test-helpers';
import type { WaitingListCampaign } from '@santashop/models';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../../../../../../../test-helpers/vitest';
import { WaitingListDispatch } from './waiting-list-dispatch';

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
	let dispatch: WaitingListDispatch;
	beforeEach(() => {
		vi.useFakeTimers();
		vi.resetAllMocks();
		preview.mockResolvedValue({ data: { canSend: true, emails } });
		list.mockResolvedValue({ data: [] });
		TestBed.configureTestingModule({
			providers: [provideCallables(endpoints)],
		});
		dispatch = TestBed.runInInjectionContext(() => new WaitingListDispatch(vi.fn()));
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
					await dispatch.reload();
					expect(dispatch.confirmed()).toBe(false);
					dispatch.confirmed.set(confirmed);
					expect(dispatch.canSend()).toBe(canSend && confirmed && versions.length === 2);
					await dispatch.send();
					if (canSend && confirmed && versions.length === 2) {
						expect(start).toHaveBeenCalledExactlyOnceWith({
							mutationId: expect.any(String),
							revisions,
						});
						expect(dispatch.confirmed()).toBe(false);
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

	it('requires a new successful preview after a refresh fails', async () => {
		await dispatch.reload();
		dispatch.confirmed.set(true);
		preview.mockRejectedValueOnce(new Error('offline'));
		await dispatch.reload();
		dispatch.confirmed.set(true);
		expect(dispatch.canSend()).toBe(false);
		await dispatch.send();
		expect(start).not.toHaveBeenCalled();
	});

	it('retains the request identity across a lost receipt and ignores overlapping sends', async () => {
		await dispatch.reload();
		dispatch.confirmed.set(true);
		start
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue({ data: queued });
		await dispatch.send();
		expect(dispatch.error()).toContain('could not start');
		const first = start.mock.calls[0][0];
		await Promise.all([dispatch.send(), dispatch.send(), dispatch.reload()]);
		expect(start).toHaveBeenCalledTimes(2);
		expect(start).toHaveBeenLastCalledWith(first);
		expect(dispatch.selected()).toEqual(queued);
		expect(dispatch.error()).toBe('');
		expect(list).toHaveBeenCalledOnce();
		await dispatch.reload();
		dispatch.confirmed.set(true);
		await dispatch.send();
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
					expect(dispatch.canResume({ ...queued, status })).toBe(
						expected[status],
					);
				}
			}),
			{ examples: [[600000], [600001]], seed: 20261213, numRuns: 16 },
		);
	});

	it('recovers from failed loads and resumes, and stops polling at completion', async () => {
		await dispatch.resume();
		expect(resume).not.toHaveBeenCalled();
		list.mockRejectedValueOnce(new Error('offline'));
		await dispatch.reload();
		expect(dispatch.error()).toContain('could not be loaded');
		const done = { ...queued, status: 'completed' };
		const paused = { ...queued, id: 'b', status: 'paused' };
		list.mockResolvedValue({ data: [done, paused] });
		await Promise.all([dispatch.reload(), dispatch.reload()]);
		expect(dispatch.selected()).toEqual(paused);
		expect(list).toHaveBeenCalledTimes(2);
		resume
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValue({ data: { ...paused, status: 'running' } });
		await dispatch.resume();
		expect(dispatch.error()).toContain('could not resume');
		await Promise.all([dispatch.resume(), dispatch.resume()]);
		expect(resume).toHaveBeenCalledTimes(2);
		expect(resume).toHaveBeenLastCalledWith({ campaignId: 'b' });
		read.mockResolvedValue({ data: { ...paused, status: 'completed' } });
		await vi.advanceTimersByTimeAsync(15000);
		expect(read).toHaveBeenCalledExactlyOnceWith({ campaignId: 'b' });
		expect(dispatch.selected()?.status).toBe('completed');
	});

	it('stops polling a departed campaign and prevents actions against the old preview while reloading', async () => {
		list.mockResolvedValueOnce({ data: [queued] });
		await dispatch.reload();
		const refreshed = deferred<{ data: WaitingListCampaign[] }>();
		list.mockReturnValueOnce(refreshed.promise);
		const pending = dispatch.reload();
		dispatch.confirmed.set(true);
		await dispatch.send();
		await dispatch.resume();
		expect(start).not.toHaveBeenCalled();
		expect(resume).not.toHaveBeenCalled();
		refreshed.resolve({ data: [] });
		await pending;
		expect(dispatch.selected()).toBeUndefined();
		await vi.advanceTimersByTimeAsync(5000);
		expect(read).not.toHaveBeenCalled();
	});

	it('does not report a late polling failure against a different campaign', async () => {
		const late = deferred<{ data: WaitingListCampaign }>();
		read.mockReturnValueOnce(late.promise);
		dispatch.select(queued);
		await vi.advanceTimersByTimeAsync(5000);
		expect(read).toHaveBeenCalledExactlyOnceWith({ campaignId: 'a' });
		const selected = { ...queued, id: 'b', status: 'completed' as const };
		dispatch.select(selected);
		late.reject(new Error('offline'));
		await vi.advanceTimersByTimeAsync(10000);
		expect(dispatch.selected()).toEqual(selected);
		expect(dispatch.error()).toBe('');
		expect(read).toHaveBeenCalledOnce();
	});

	it('ignores late status for a different selection and stops retrying a failed read', async () => {
		const late = deferred<{ data: WaitingListCampaign }>();
		read.mockReturnValueOnce(late.promise).mockRejectedValue(
			new Error('offline'),
		);
		dispatch.select(queued);
		await vi.advanceTimersByTimeAsync(5000);
		const other = { ...queued, id: 'b' };
		dispatch.select(other);
		late.resolve({ data: { ...queued, status: 'completed' } });
		await vi.advanceTimersByTimeAsync(15000);
		expect(dispatch.selected()).toEqual(other);
		expect(read.mock.calls).toEqual([
			[{ campaignId: 'a' }],
			[{ campaignId: 'b' }],
		]);
		expect(dispatch.error()).toContain('Reload');
	});
});
