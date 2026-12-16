import * as fc from 'fast-check';
import { deferred } from '../../../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import { AuthService, PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerOperationsPage } from './owner-operations.page';
import { OwnerOperationsService } from './owner-operations.service';

describe('OwnerOperationsPage', () => {
	let component: OwnerOperationsPage;
	const preview = vi.fn();
	const start = vi.fn();
	const get = vi.fn();
	const getExportUrl = vi.fn();
	const reauthenticate = vi.fn();

	beforeEach(() => {
		vi.resetAllMocks();
		TestBed.configureTestingModule({
			providers: [
				OwnerOperationsPage,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{ provide: AuthService, useValue: { reauthenticate } },
				{
					provide: OwnerOperationsService,
					useValue: { preview, start, get, getExportUrl },
				},
			],
		});
		component = TestBed.inject(OwnerOperationsPage);
	});

	it('switches the year when a yearly reset is selected and clears prior state', () => {
		component.preview.set({ previewId: 'old' } as never);
		component.operation.set({ id: 'old' } as never);
		component.errorMessage.set('old error');
		component.form.controls.operation.setValue('yearly-reset');

		component.onOperationChange();

		expect(component.preview()).toBeUndefined();
		expect(component.operation()).toBeUndefined();
		expect(component.form.controls.programYear.value).toBe(
			new Date().getFullYear() - 1,
		);
	});

	it('creates a preview with the requested seasonal year and clears confirmation', async () => {
		preview.mockResolvedValue({
			previewId: 'preview-1',
			operation: 'queue-reminder-emails',
			confirmationPhrase: 'CONFIRM',
		});
		component.form.controls.confirmationPhrase.setValue('stale');

		await component.createPreview();

		expect(preview).toHaveBeenCalledWith({
			operation: 'queue-reminder-emails',
			programYear: 2026,
		});
		expect(component.preview()).toMatchObject({ previewId: 'preview-1' });
		expect(component.form.controls.confirmationPhrase.value).toBe('');
		expect(component.statusMessage()).toContain('Preview ready');
		expect(component.busy()).toBe(false);
	});

	it('ignores previews returned after choosing another operation', async () => {
		const pending = deferred<{ previewId: string }>();
		preview.mockReturnValueOnce(pending.promise);
		const request = component.createPreview();
		component.form.controls.operation.setValue('yearly-reset');
		component.onOperationChange();
		pending.resolve({ previewId: 'old' });
		await request;
		expect(component.preview()).toBeUndefined();
		expect(component.busy()).toBe(false);
		expect(component.statusMessage()).toBe('');
	});

	it.each(['operation', 'year'])('requires a fresh preview if the %s changes during sign-in', async (field) => {
		preview.mockResolvedValueOnce({ previewId: 'prior' });
		await component.createPreview();
		component.form.patchValue({ password: 'pass', confirmationPhrase: 'CONFIRM' });
		const auth = deferred();
		reauthenticate.mockReturnValueOnce(auth.promise);
		const request = component.start();
		expect(reauthenticate).toHaveBeenCalledOnce();
		if (field === 'year') component.form.controls.programYear.setValue(2025);
		else {
			component.form.controls.operation.setValue('yearly-reset');
			component.onOperationChange();
		}
		auth.resolve();
		await request;
		expect(start).not.toHaveBeenCalled();
		expect(component.preview()).toBeUndefined();
		expect(component.busy()).toBe(false);
		expect(component.statusMessage()).toBe('');
	});

	it('marks invalid forms touched instead of starting a privileged operation', async () => {
		await component.start();

		expect(start).not.toHaveBeenCalled();
		expect(component.form.touched).toBe(true);
	});

	it('starts once, reauthenticates and resumes the same job across failed status reads', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.uuid(),
				fc.integer({ min: 0, max: 4 }),
				async (operationId, failures) => {
					vi.clearAllMocks();
					component.onOperationChange();
					component.preview.set({ previewId: 'preview-1' } as never);
					component.form.patchValue({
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
					await component.start();
					expect(reauthenticate).toHaveBeenCalledExactlyOnceWith(
						'password',
					);
					expect(component.form.controls.password.value).toBe('');
					for (let i = 0; i < failures; i++) {
						expect(component.operationId()).toBe(operationId);
						expect(component.errorMessage()).toBe(
							'Connection lost',
						);
						expect(component.busy()).toBe(false);
						await component.refreshStatus();
					}
					await component.start();
					expect(start).toHaveBeenCalledExactlyOnceWith({
						previewId: 'preview-1',
						confirmationPhrase: 'CONFIRM',
					});
					expect(get.mock.calls).toEqual(
						Array(failures + 1).fill([operationId]),
					);
					expect(component.operation()?.status).toBe('succeeded');
					expect(component.errorMessage()).toBe('');
					expect(component.busy()).toBe(false);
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
			component.operationId.set('old-operation');
			const pending = component.refreshStatus();
			component.onOperationChange();
			if (failed) status.reject(new Error('Old request failed'));
			else status.resolve({ id: 'old-operation', status: 'succeeded' });
			await pending;
			expect(component.operation()).toBeUndefined();
			expect(component.operationId()).toBeUndefined();
			expect(component.errorMessage()).toBe('');
			expect(component.busy()).toBe(false);
		},
	);

	it('reports failed operation and callable errors to the operator', async () => {
		get.mockResolvedValue({
			id: 'operation-1',
			operation: 'yearly-reset',
			status: 'failed',
			errorMessage: 'Denied',
		});

		component.operationId.set('operation-1');
		await component.refreshStatus();
		expect(component.errorMessage()).toBe('Denied');
		get.mockRejectedValueOnce({ details: 'Use owner access' });
		await component.refreshStatus();
		expect(component.errorMessage()).toBe('Use owner access');
		expect(component.busy()).toBe(false);
		expect(component.statusMessage()).toBe('');
	});

	it('stops before polling or exporting an unconfirmed operation', async () => {
		await component.refreshStatus();
		await component.downloadExport();
		expect(getExportUrl).not.toHaveBeenCalled();
		preview
			.mockRejectedValueOnce({})
			.mockResolvedValue({ previewId: 'preview' });
		await component.createPreview();
		expect(component.errorMessage()).toBe('An unexpected error occurred.');
		await component.createPreview();
		component.form.patchValue({
			password: 'invalid',
			confirmationPhrase: 'CONFIRM',
		});
		reauthenticate.mockRejectedValueOnce(new Error('Reauthenticate'));
		await component.start();
		expect(component.errorMessage()).toBe('Reauthenticate');
		expect(component.busy()).toBe(false);
		expect(start).not.toHaveBeenCalled();
		expect(get).not.toHaveBeenCalled();
	});
	it('reports completed work with the correct metric and stage, including zero totals', async () => {
		component.operationId.set('run');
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
			await component.refreshStatus();
			const job = component.operation();
			if (!job) throw new Error('Missing operation receipt');
			expect(component.resultMessage(job)).toBe(expected);
			expect(component.statusMessage()).toContain(
				'Removed registrations',
			);
		}
	});

	it('stops automatic polling after failure and resumes the same job on refresh', async () => {
		vi.useFakeTimers();
		try {
			component.operationId.set('job-1');
			get.mockResolvedValueOnce({ id: 'job-1', status: 'running' });
			get.mockRejectedValueOnce(new Error('Polling interrupted'));
			await component.refreshStatus();
			await vi.advanceTimersByTimeAsync(2000);
			expect(component.errorMessage()).toBe('Polling interrupted');
			expect(component.busy()).toBe(false);
			await vi.advanceTimersByTimeAsync(4000);
			expect(get).toHaveBeenCalledTimes(2);
			get.mockResolvedValue({ id: 'job-1', status: 'succeeded' });
			await component.refreshStatus();
			expect(get).toHaveBeenLastCalledWith('job-1');
			expect(component.operation()?.status).toBe('succeeded');
			expect(start).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
});
