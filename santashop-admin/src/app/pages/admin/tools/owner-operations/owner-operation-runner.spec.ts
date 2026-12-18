import * as fc from 'fast-check';
import { deferred } from '../../../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import { AuthService, PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerOperationRunner } from './owner-operation-runner';
import { OwnerOperationsService } from './owner-operations.service';

describe('OwnerOperationRunner', () => {
	let runner: OwnerOperationRunner;
	const preview = vi.fn();
	const start = vi.fn();
	const get = vi.fn();
	const getExportUrl = vi.fn();
	const reauthenticate = vi.fn();

	beforeEach(() => {
		vi.resetAllMocks();
		TestBed.configureTestingModule({
			providers: [
				OwnerOperationRunner,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{ provide: AuthService, useValue: { reauthenticate } },
				{
					provide: OwnerOperationsService,
					useValue: { preview, start, get, getExportUrl },
				},
			],
		});
		runner = TestBed.inject(OwnerOperationRunner);
	});

	it('switches the year when a yearly reset is selected and clears prior state', () => {
		runner.preview.set({ previewId: 'old' } as never);
		runner.operation.set({ id: 'old' } as never);
		runner.errorMessage.set('old error');
		runner.form.controls.operation.setValue('yearly-reset');

		runner.onOperationChange();

		expect(runner.preview()).toBeUndefined();
		expect(runner.operation()).toBeUndefined();
		expect(runner.form.controls.programYear.value).toBe(
			new Date().getFullYear() - 1,
		);
	});

	it('creates a preview with the requested seasonal year and clears confirmation', async () => {
		preview.mockResolvedValue({
			previewId: 'preview-1',
			operation: 'queue-reminder-emails',
			confirmationPhrase: 'CONFIRM',
		});
		runner.form.controls.confirmationPhrase.setValue('stale');

		await runner.createPreview();

		expect(preview).toHaveBeenCalledWith({
			operation: 'queue-reminder-emails',
			programYear: 2026,
		});
		expect(runner.preview()).toMatchObject({ previewId: 'preview-1' });
		expect(runner.form.controls.confirmationPhrase.value).toBe('');
		expect(runner.statusMessage()).toContain('Preview ready');
		expect(runner.busy()).toBe(false);
	});

	it('ignores previews returned after choosing another operation', async () => {
		const pending = deferred<{ previewId: string }>();
		preview.mockReturnValueOnce(pending.promise);
		const request = runner.createPreview();
		runner.form.controls.operation.setValue('yearly-reset');
		runner.onOperationChange();
		pending.resolve({ previewId: 'old' });
		await request;
		expect(runner.preview()).toBeUndefined();
		expect(runner.busy()).toBe(false);
		expect(runner.statusMessage()).toBe('');
	});

	it.each(['operation', 'year', 'session'])('requires a fresh preview if the %s changes during sign-in', async (field) => {
		preview.mockResolvedValueOnce({ previewId: 'prior' });
		await runner.createPreview();
		runner.form.patchValue({ password: 'pass', confirmationPhrase: 'CONFIRM' });
		const auth = deferred();
		reauthenticate.mockReturnValueOnce(auth.promise);
		const request = runner.start();
		expect(reauthenticate).toHaveBeenCalledOnce();
		if (field === 'session') TestBed.resetTestingModule();
		else if (field === 'year') runner.form.controls.programYear.setValue(2025);
		else {
			runner.form.controls.operation.setValue('yearly-reset');
			runner.onOperationChange();
		}
		auth.resolve();
		await request;
		expect(start).not.toHaveBeenCalled();
		expect(runner.preview()).toBeUndefined();
		expect(runner.busy()).toBe(false);
		expect(runner.statusMessage()).toBe('');
	});

	it('marks invalid forms touched instead of starting a privileged operation', async () => {
		await runner.start();

		expect(start).not.toHaveBeenCalled();
		expect(runner.form.touched).toBe(true);
	});

	it('starts once, reauthenticates and resumes the same job across failed status reads', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.uuid(),
				fc.integer({ min: 0, max: 4 }),
				async (operationId, failures) => {
					vi.clearAllMocks();
					runner.onOperationChange();
					runner.preview.set({ previewId: 'preview-1' } as never);
					runner.form.patchValue({
						password: 'password',
						confirmationPhrase: 'CONFIRM',
					});
					start.mockResolvedValue({ operationId });
					get.mockResolvedValue({
						id: operationId,
						status: 'succeeded',
					});
					for (let i = 0; i < failures; i++)
						get.mockRejectedValueOnce(new Error('Connection lost'));
					await runner.start();
					expect(reauthenticate).toHaveBeenCalledExactlyOnceWith(
						'password',
					);
					expect(runner.form.controls.password.value).toBe('');
					for (let i = 0; i < failures; i++) {
						expect(runner.operationId()).toBe(operationId);
						expect(runner.errorMessage()).toBe(
							'Connection lost',
						);
						expect(runner.busy()).toBe(false);
						await runner.refreshStatus();
					}
					await runner.start();
					expect(start).toHaveBeenCalledExactlyOnceWith({
						previewId: 'preview-1',
						confirmationPhrase: 'CONFIRM',
					});
					expect(get.mock.calls).toEqual(
						Array(failures + 1).fill([operationId]),
					);
					expect(runner.operation()?.status).toBe('succeeded');
					expect(runner.errorMessage()).toBe('');
					expect(runner.busy()).toBe(false);
				},
			),
			{
				seed: 20261213,
				numRuns: 8,
				examples: [
					['operation-1', 0],
					['operation-2', 1],
				],
			},
		);
	});
	it.each([true, false])(
		'ignores stale status after a selection change (failed=%s)',
		async (failed) => {
			const status = deferred<unknown>();
			get.mockReturnValue(status.promise);
			runner.operationId.set('old-operation');
			const pending = runner.refreshStatus();
			runner.onOperationChange();
			if (failed) status.reject(new Error('Old request failed'));
			else status.resolve({ id: 'old-operation', status: 'succeeded' });
			await pending;
			expect(runner.operation()).toBeUndefined();
			expect(runner.operationId()).toBeUndefined();
			expect(runner.errorMessage()).toBe('');
			expect(runner.busy()).toBe(false);
		},
	);

	it('reports failed operation and callable errors to the operator', async () => {
		get.mockResolvedValue({
			id: 'operation-1',
			operation: 'yearly-reset',
			status: 'failed',
			errorMessage: 'Denied',
		});

		runner.operationId.set('operation-1');
		await runner.refreshStatus();
		expect(runner.errorMessage()).toBe('Denied');
		get.mockRejectedValueOnce({ details: 'Use owner access' });
		await runner.refreshStatus();
		expect(runner.errorMessage()).toBe('Use owner access');
		expect(runner.busy()).toBe(false);
		expect(runner.statusMessage()).toBe('');
	});

	it('stops before polling or exporting an unconfirmed operation', async () => {
		await runner.refreshStatus();
		await runner.downloadExport();
		expect(getExportUrl).not.toHaveBeenCalled();
		preview
			.mockRejectedValueOnce({})
			.mockResolvedValue({ previewId: 'preview' });
		await runner.createPreview();
		expect(runner.errorMessage()).toBe('An unexpected error occurred.');
		await runner.createPreview();
		runner.form.patchValue({
			password: 'invalid',
			confirmationPhrase: 'CONFIRM',
		});
		reauthenticate.mockRejectedValueOnce(new Error('Reauthenticate'));
		await runner.start();
		expect(runner.errorMessage()).toBe('Reauthenticate');
		expect(runner.busy()).toBe(false);
		expect(start).not.toHaveBeenCalled();
		expect(get).not.toHaveBeenCalled();
	});
	it('reports completed work with the correct metric and stage, including zero totals', async () => {
		runner.operationId.set('run');
		const cases = [
			[{ rows: 0 }, 'Created an export with 0 rows.'],
			[{ records: 5 }, 'Rebuilt check-in statistics from 5 records.'],
			[{ repaired: 2 }, 'Repaired 2 registration check-in flags.'],
			[
				{ created: 8, skipped: 3 },
				'Created 8 schedules and skipped 3 existing schedules.',
			],
			[{ message: 'Done' }, 'Done'],
			[undefined, ''],
		] as const;
		for (const [result, expected] of cases) {
			get.mockResolvedValueOnce({
				id: 'run',
				operation: 'yearly-reset',
				status: 'succeeded',
				stage: 'purged-registrations',
				result,
			});
			await runner.refreshStatus();
			const job = runner.operation();
			if (!job) throw new Error('Missing operation receipt');
			expect(runner.resultMessage(job)).toBe(expected);
			expect(runner.statusMessage()).toContain(
				'Removed registrations',
			);
		}
	});

	it('stops automatic polling after failure and resumes the same job on refresh', async () => {
		vi.useFakeTimers();
		try {
			runner.operationId.set('job-1');
			get.mockResolvedValueOnce({ id: 'job-1', status: 'running' });
			get.mockRejectedValueOnce(new Error('Polling interrupted'));
			await runner.refreshStatus();
			await vi.advanceTimersByTimeAsync(4_999);
			expect(get).toHaveBeenCalledOnce();
			await vi.advanceTimersByTimeAsync(1);
			expect(runner.errorMessage()).toBe('Polling interrupted');
			expect(runner.busy()).toBe(false);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(get).toHaveBeenCalledTimes(2);
			get.mockResolvedValue({ id: 'job-1', status: 'succeeded' });
			await runner.refreshStatus();
			expect(get).toHaveBeenLastCalledWith('job-1');
			expect(runner.operation()?.status).toBe('succeeded');
			await vi.advanceTimersByTimeAsync(10_000);
			expect(get).toHaveBeenCalledTimes(3);
			expect(start).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
});
