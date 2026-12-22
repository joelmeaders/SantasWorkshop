import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';

const START = new Date('2026-09-09T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const lockPath = 'ownerOperationLocks/yearly-reset';
const backupName = 'operations/backup-1';
const task = { data: { operationId: 'reset-1' } };
type WorkerModule = typeof import('../../../src/fn/ownerOperationWorker');

type Reset = Parameters<WorkerModule['executeYearlyReset']>[1] &
	Record<string, unknown>;
type AdminMock = ReturnType<typeof createBackgroundAdminMock>;

const setup = async (
	overrides: Record<string, unknown> = {},
	seasonOpen = true,
): Promise<{
	worker: () => Promise<void>;
	executeYearlyReset: WorkerModule['executeYearlyReset'];
	lock: ReturnType<AdminMock['getDocRef']>;
	ref: ReturnType<AdminMock['getDocRef']>;
	db: AdminMock;
	operation: Reset;
	enqueue: ReturnType<typeof vi.fn>;
	getOperation: ReturnType<typeof vi.fn>;
	recursiveDelete: ReturnType<typeof vi.fn>;
	getFiles: ReturnType<typeof vi.fn>;
	deleteFile: ReturnType<typeof vi.fn>;
}> => {
	vi.useFakeTimers();
	vi.setSystemTime(START);
	const db = createBackgroundAdminMock();
	const operation: Reset = {
		operation: 'yearly-reset',
		status: 'queued',
		stage: 'queued',
		projectId: 'santas-workshop-test',
		programYear: 2025,
		actorUid: 'owner-1',
		counts: {},
		progress: {},
		createdAt: START,
		...overrides,
	};
	const ref = db.getDocRef('ownerOperations/reset-1');
	ref.get.mockImplementation(async () => ({
		exists: true,
		data: () => ({ ...operation }),
	}));
	ref.set.mockImplementation(async (update: Record<string, unknown>) => {
		Object.assign(operation, update);
	});
	const lock = db.getDocRef(lockPath);
	db.setDocSnapshot(lockPath, task.data);
	lock.create.mockImplementation(async (value: Record<string, unknown>) => {
		db.setDocSnapshot(lockPath, value);
	});
	lock.delete.mockImplementation(async () => {
		db.setDocSnapshot(lockPath, {}, false);
	});
	const recursiveDelete = vi.fn().mockResolvedValue(undefined);
	const getOperation = vi.fn().mockResolvedValue([{ done: false }]);
	db.databasePath.mockReturnValue(
		'projects/santas-workshop-test/databases/(default)',
	);
	db.exportDocuments.mockResolvedValue([{ name: backupName }]);
	db.module.firestore.v1.FirestoreAdminClient = class {
		public readonly databasePath = db.databasePath;
		public readonly exportDocuments = db.exportDocuments;
		public readonly operationsClient = { getOperation };
	};
	const { collection, getAll, runTransaction } = db;
	db.module.firestore.mockReturnValue({
		collection,
		getAll,
		runTransaction,
		recursiveDelete,
	});
	db.setCollectionDocs('staff', []);
	db.listUsers.mockResolvedValue({ users: [] });
	const getFiles = vi.fn().mockResolvedValue([[]]);
	const deleteFile = vi.fn().mockResolvedValue(undefined);
	db.module.storage.mockReturnValue({
		bucket: () => ({ getFiles, file: () => ({ delete: deleteFile }) }),
	});
	const enqueue = vi.fn().mockResolvedValue(undefined);
	vi.resetModules();
	vi.doMock('firebase-admin', () => ({
		...db.module,
		app: vi.fn(() => ({})),
	}));
	vi.doMock('firebase-admin/functions', () => ({
		getFunctions: () => ({ taskQueue: () => ({ enqueue }) }),
	}));
	vi.doMock('../../../src/fn/ownerOperations', () => ({
		isOwnerOperationSeasonOpen: () => seasonOpen,
		assertRecentMarketingExport: vi.fn().mockResolvedValue(undefined),
	}));
	const { default: run, executeYearlyReset } =
		await vi.importActual<WorkerModule>(
			'../../../src/fn/ownerOperationWorker',
		);
	return {
		worker: () => run(task),
		executeYearlyReset,
		lock,
		ref,
		db,
		operation,
		enqueue,
		getOperation,
		recursiveDelete,
		getFiles,
		deleteFile,
	};
};
async function afterBackup(): ReturnType<typeof setup> {
	const state = await setup({ backupOperationName: backupName });
	state.getOperation.mockResolvedValue([{ done: true }]);
	return state;
}
afterEach(() => {
	vi.useRealTimers();
	vi.doUnmock('../../../src/fn/ownerOperations');
});

describe('owner operation continuation limits', () => {
	it('deletes a large QR inventory with at most one page and ten deletes in flight', async () => {
		const { worker, getFiles, deleteFile, operation } = await afterBackup();
		let deleted = 0;
		let active = 0;
		let peak = 0;
		getFiles.mockImplementation(async (query: { pageToken?: string }) => {
			const page = Number(query.pageToken ?? 0);
			expect(deleted).toBe(page * 250);
			expect(active).toBe(0);
			expect(query).toMatchObject({
				maxResults: 250,
				autoPaginate: false,
			});
			return [
				Array.from({ length: 250 }, (_, i) => ({
					name: `registrations/${page * 250 + i}`,
				})),
				page < 49 ? { pageToken: String(page + 1) } : undefined,
			];
		});
		deleteFile.mockImplementation(async () => {
			active++;
			peak = Math.max(peak, active);
			await Promise.resolve();
			active--;
			deleted++;
		});
		await worker();
		expect(deleted).toBe(12_500);
		expect(peak).toBe(10);
		expect(deleteFile).toHaveBeenCalledWith({ ignoreNotFound: true });
		expect(operation['progress']).toMatchObject({ qrComplete: 1 });
	});

	it('waits for in-flight QR deletes before reporting a failure or releasing the lock', async () => {
		const { worker, lock, getFiles, deleteFile, operation } =
			await afterBackup();
		getFiles.mockResolvedValue([
			Array.from({ length: 10 }, (_, i) => ({
				name: `registrations/${i}`,
			})),
			{ pageToken: 'next-page' },
		]);
		let finish: (() => void) | undefined;
		const pending = new Promise<void>((resolve) => {
			finish = resolve;
		});
		deleteFile
			.mockRejectedValueOnce(new Error('delete failed'))
			.mockImplementationOnce(() => pending);
		const result = expect(worker()).rejects.toThrow('delete failed');
		await vi.waitFor(() => expect(deleteFile).toHaveBeenCalledTimes(10));
		expect(operation['status']).toBe('running');
		expect(operation['progress']).not.toHaveProperty('qrComplete');
		expect(lock.delete).not.toHaveBeenCalled();
		finish?.();
		await result;
		expect(getFiles).toHaveBeenCalledOnce();
		expect(operation['status']).toBe('failed');
		expect(operation['progress']).not.toHaveProperty('qrComplete');
	});

	it('deletes each Auth page before fetching the next and retains every staff protection', async () => {
		const { worker, db, operation, getFiles } = await afterBackup();
		db.setDocSnapshot('staff/staff-record', { roles: [] });
		let deleted = 0;
		const requestTimes: number[] = [];
		db.listUsers.mockImplementation(
			async (limit: number, token?: string) => {
				expect(limit).toBe(250);
				const page = Number(token ?? 0);
				expect(deleted).toBe(page * 250);
				if (page === 50)
					return {
						users: [
							{ uid: 'staff-record' },
							{ uid: 'owner', customClaims: { owner: true } },
							{
								uid: 'staff-claim',
								customClaims: { roles: ['admin'] },
							},
						],
					};
				return {
					users: Array.from({ length: limit }, (_, i) => ({
						uid: `customer-${page * limit + i}`,
						disabled: i % 2 === 0,
					})),
					pageToken: String(page + 1),
				};
			},
		);
		db.deleteUsers.mockImplementation(async (uids: string[]) => {
			requestTimes.push(Date.now());
			expect(uids).toHaveLength(250);
			expect(uids.every((uid) => uid.startsWith('customer-'))).toBe(true);
			deleted += uids.length;
			return { successCount: uids.length, failureCount: 0, errors: [] };
		});
		const run = worker();
		await vi.runAllTimersAsync();
		await run;
		expect(deleted).toBe(12_500);
		expect(requestTimes).toHaveLength(50);
		for (let index = 1; index < requestTimes.length; index++) {
			expect(
				requestTimes[index] - requestTimes[index - 1],
			).toBeGreaterThanOrEqual(1000);
		}
		expect(db.getAll.mock.calls.every((args) => args.length <= 251)).toBe(
			true,
		);
		expect(db.getAll.mock.calls[0].at(-1)).toEqual({
			fieldMask: [],
		});
		expect(operation).toMatchObject({
			status: 'succeeded',
			progress: {
				deletedAuthUsers: 12_500,
				authComplete: 1,
				qrComplete: 1,
			},
		});
		expect(getFiles).toHaveBeenCalledExactlyOnceWith({
			prefix: 'registrations/',
			fields: 'items(name),nextPageToken',
			autoPaginate: false,
			maxResults: 250,
		});
		expect(operation['result']).not.toHaveProperty('deletedQrImages');
	});

	it('resumes partial Auth failures without reporting success or repeating completed collection deletes', async () => {
		const state = await afterBackup();
		const { worker, db, operation } = state;
		db.listUsers
			.mockResolvedValueOnce({ users: [{ uid: 'one' }, { uid: 'two' }] })
			.mockResolvedValue({ users: [{ uid: 'two' }] });
		const deleted = { successCount: 1, failureCount: 0, errors: [] };
		db.deleteUsers
			.mockResolvedValueOnce({ ...deleted, failureCount: 1 })
			.mockResolvedValue(deleted);
		const failedRun =
			expect(worker()).rejects.toThrow('Failed to delete 1');
		await vi.runAllTimersAsync();
		await failedRun;
		expect(operation).toMatchObject({
			status: 'failed',
			progress: { deletedAuthUsers: 1 },
		});
		expect(operation['progress']).not.toHaveProperty('authComplete');
		expect(state.getFiles).not.toHaveBeenCalled();
		state.recursiveDelete.mockClear();
		const retry = worker();
		await vi.runAllTimersAsync();
		await retry;
		expect(operation).toMatchObject({
			status: 'succeeded',
			result: { deletedAuthUsers: 2 },
		});
		expect(state.recursiveDelete).not.toHaveBeenCalled();
		expect(state.getOperation).toHaveBeenCalledOnce();
	});

	it.each(['auth/quota-exceeded', 'auth/too-many-requests'])(
		'retries %s on the same Auth batch without releasing the lock or double counting',
		async (code) => {
			const { worker, db, operation, lock, enqueue } =
				await afterBackup();
			db.listUsers
				.mockResolvedValueOnce({
					users: [{ uid: 'one' }],
					pageToken: 'next',
				})
				.mockResolvedValue({ users: [{ uid: 'two' }] });
			const requestTimes: number[] = [];
			db.deleteUsers.mockImplementation(async () => {
				requestTimes.push(Date.now() - START.getTime());
				if (requestTimes.length === 2 || requestTimes.length === 3) {
					expect(operation['progress']).toMatchObject({
						deletedAuthUsers: 1,
					});
					expect(operation['status']).toBe('running');
					expect(lock.delete).not.toHaveBeenCalled();
					throw Object.assign(
						new Error('Exceeded quota for batch deleting accounts'),
						{ code },
					);
				}
				return { successCount: 1, failureCount: 0, errors: [] };
			});
			const run = worker();
			await vi.advanceTimersByTimeAsync(1099);
			expect(db.deleteUsers).not.toHaveBeenCalled();
			await vi.runAllTimersAsync();
			await run;
			expect(requestTimes).toEqual([1100, 2200, 4400, 8800]);
			expect(db.deleteUsers.mock.calls).toEqual([
				[['one']],
				[['two']],
				[['two']],
				[['two']],
			]);
			expect(operation).toMatchObject({
				status: 'succeeded',
				progress: { deletedAuthUsers: 2, authComplete: 1 },
			});
			expect(enqueue).not.toHaveBeenCalled();
		},
	);

	it.each([
		{ code: 'auth/quota-exceeded', attempts: 5 },
		{ code: 'auth/insufficient-permission', attempts: 1 },
		{ code: 'auth/internal-error', attempts: 1 },
	])(
		'stops after $attempts attempts for $code and preserves incomplete Auth state',
		async ({ code, attempts }) => {
			const state = await afterBackup();
			const { worker, db, operation } = state;
			db.listUsers.mockResolvedValue({ users: [{ uid: 'one' }] });
			const error = Object.assign(new Error('Auth deletion failed'), {
				code,
			});
			db.deleteUsers.mockRejectedValue(error);
			const run = expect(worker()).rejects.toBe(error);
			await vi.runAllTimersAsync();
			await run;
			expect(db.deleteUsers).toHaveBeenCalledTimes(attempts);
			expect(operation['status']).toBe('failed');
			expect(operation['progress']).not.toHaveProperty('authComplete');
			expect(operation['progress']).not.toHaveProperty(
				'deletedAuthUsers',
			);
			expect(state.getFiles).not.toHaveBeenCalled();
			expect(state.enqueue).not.toHaveBeenCalled();
			expect(vi.getTimerCount()).toBe(0);
		},
	);

	it('retries failed QR deletion and skips it after recorded completion', async () => {
		const state = await afterBackup();
		const { worker, operation, getFiles } = state;
		getFiles.mockRejectedValueOnce(new Error('storage unavailable'));
		await expect(worker()).rejects.toThrow('storage unavailable');
		expect(operation['progress']).not.toHaveProperty('qrComplete');
		state.recursiveDelete.mockClear();
		state.db.listUsers.mockClear();
		await worker();
		expect(operation).toMatchObject({
			status: 'succeeded',
			progress: { qrComplete: 1 },
		});
		expect(getFiles).toHaveBeenCalledTimes(2);
		expect(state.recursiveDelete).not.toHaveBeenCalled();
		expect(state.db.listUsers).not.toHaveBeenCalled();
		await worker();
		expect(getFiles).toHaveBeenCalledTimes(2);
	});

	it('never deletes data when backup fails and preserves the provider failure', async () => {
		const { worker, getOperation, recursiveDelete } = await setup({
			backupOperationName: backupName,
			status: 'backing-up',
			stage: 'waiting-for-backup',
		});
		getOperation.mockResolvedValue([
			{ done: true, error: { message: 'export failed' } },
		]);
		await expect(worker()).rejects.toThrow(
			'Firestore backup failed: export failed',
		);
		expect(getOperation).toHaveBeenCalledWith({
			name: backupName,
		});
		expect(recursiveDelete).not.toHaveBeenCalled();
	});
	it('charges queue delay and backup polling to the original one-hour deadline', async () => {
		const elapsed = fc.integer({ min: 0, max: HOUR * 2 });
		const check = fc.asyncProperty(
			elapsed,
			elapsed,
			fc.boolean(),
			async (age, latency, completedLate) => {
				const createdAt = new Date(START.getTime() - age);
				const name = backupName;
				const expired = age + latency >= HOUR;
				const state = await setup(
					age >= HOUR
						? { createdAt }
						: { createdAt, backupOperationName: name },
				);
				const { operation, getOperation } = state;
				getOperation.mockImplementation(async () => {
					vi.setSystemTime(START.getTime() + latency);
					return [{ done: expired && completedLate }];
				});
				await state.worker();
				expect(state.recursiveDelete).not.toHaveBeenCalled();
				expect(operation['purgeStartedAt']).toBeUndefined();
				expect(state.db.exportDocuments).not.toHaveBeenCalled();
				if (age < HOUR)
					expect(getOperation).toHaveBeenCalledWith({ name });
				if (expired) {
					expect(operation).toMatchObject({
						status: 'failed',
						stage: 'backup-timeout',
					});
					expect(operation['errorMessage']).toContain(
						'export may still finish',
					);
					expect(state.enqueue).not.toHaveBeenCalled();
					expect(state.lock.delete).toHaveBeenCalledOnce();
				} else {
					expect(operation).toMatchObject({
						status: 'backing-up',
						stage: 'waiting-for-backup',
						createdAt,
					});
					expect(state.enqueue).toHaveBeenCalledWith(task.data, {
						scheduleDelaySeconds: 30,
					});
					expect(state.lock.delete).not.toHaveBeenCalled();
				}
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 16,
			examples: [
				[HOUR, 0, false],
				[0, 0, false],
				[0, HOUR, true],
				[HOUR - 1, 0, false],
				[HOUR - 1, 1, true],
				[HOUR - 1, 1, false],
			],
		});
	});
	it('defers deletion and keeps the export handle even across the deadline', async () => {
		const check = fc.asyncProperty(
			fc.integer({ min: 0, max: 2 * HOUR }),
			fc.uuid(),
			async (latency, id) => {
				const state = await setup();
				const { operation, db, enqueue } = state;
				const name = 'operations/' + id;
				db.exportDocuments.mockImplementation(async () => {
					vi.setSystemTime(START.getTime() + latency);
					return [{ name }];
				});
				if (latency >= HOUR) {
					await state.worker();
					expect(operation['stage']).toBe('backup-timeout');
					expect(enqueue).not.toHaveBeenCalled();
				} else {
					await expect(
						state.executeYearlyReset('reset-1', operation),
					).resolves.toEqual({
						message: 'Firestore backup started.',
						deferred: true,
					});
					expect(enqueue).toHaveBeenCalledWith(task.data, {
						scheduleDelaySeconds: 30,
					});
				}
				expect(operation).toMatchObject({
					backupOperationName: name,
					backupLocation: expect.stringContaining(
						'/yearly-reset/2025/reset-1',
					),
				});
				expect(db.exportDocuments).toHaveBeenCalledWith(
					expect.objectContaining({
						collectionIds: [],
						outputUriPrefix: operation['backupLocation'],
					}),
				);
				expect(state.recursiveDelete).not.toHaveBeenCalled();
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 10,
			examples: [
				[0, 'fast'],
				[HOUR, 'slow'],
			],
		});
	});
	it('retries terminal cleanup without changing the timeout or releasing a newer lock', async () => {
		const check = fc.asyncProperty(
			fc.uuid(),
			fc.boolean(),
			async (newId, replaced) => {
				const { worker, db, lock, ref, operation, enqueue } =
					await setup({
						createdAt: new Date(START.getTime() - HOUR),
					});
				lock.delete.mockRejectedValueOnce(
					new Error('lock write failed'),
				);
				await expect(worker()).rejects.toThrow('lock write failed');
				expect(operation).toMatchObject({
					status: 'failed',
					stage: 'backup-timeout',
				});
				ref.set.mockClear();
				db.runTransaction.mockRejectedValueOnce(
					new Error('transaction unavailable'),
				);
				await expect(worker()).rejects.toThrow(
					'transaction unavailable',
				);
				if (replaced)
					db.setDocSnapshot(lockPath, { operationId: newId });
				await worker();
				expect(lock.delete).toHaveBeenCalledTimes(replaced ? 1 : 2);
				expect(ref.set).not.toHaveBeenCalled();
				expect(operation['stage']).toBe('backup-timeout');
				expect(enqueue).not.toHaveBeenCalled();
				expect(db.exportDocuments).not.toHaveBeenCalled();
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 8,
			examples: [
				['other', true],
				['other', false],
			],
		});
	});

	it('persists the purge marker before deletion and resumes partial work after the deadline', async () => {
		const { worker, operation, getOperation, recursiveDelete, enqueue } =
			await afterBackup();
		recursiveDelete.mockImplementationOnce(async () => {
			expect(operation['purgeStartedAt']).toEqual(START);
			throw new Error('partial deletion failed');
		});
		await expect(worker()).rejects.toThrow('partial deletion failed');
		expect(operation).toMatchObject({
			status: 'failed',
			stage: 'failed',
			purgeStartedAt: START,
		});
		vi.setSystemTime(START.getTime() + 2 * HOUR);
		await worker();
		expect(operation['status']).toBe('succeeded');
		expect(getOperation).toHaveBeenCalledOnce();
		expect(recursiveDelete.mock.calls.length).toBeGreaterThan(1);
		expect(enqueue).not.toHaveBeenCalled();
	});

	it('does not delete anything when the purge marker cannot be persisted', async () => {
		const { worker, ref, operation, recursiveDelete } = await afterBackup();
		ref.set.mockImplementation(async (update: Record<string, unknown>) => {
			if (update['purgeStartedAt'])
				throw new Error('marker write failed');
			Object.assign(operation, update);
		});
		await expect(worker()).rejects.toThrow('marker write failed');
		expect(recursiveDelete).not.toHaveBeenCalled();
	});

	it('preserves a completed reset when its final write loses the acknowledgement', async () => {
		const { worker, ref, operation, recursiveDelete, getOperation } = await afterBackup();
		ref.set.mockImplementation(async (update: Record<string, unknown>) => {
			Object.assign(operation, update);
			if (update['status'] === 'succeeded') throw new Error('Completion acknowledgement lost');
		});

		await worker();
		const completed = { ...operation };
		expect(completed).toMatchObject({ status: 'succeeded', stage: 'completed' });
		const deletes = recursiveDelete.mock.calls.length;
		expect(deletes).toBeGreaterThan(0);

		await worker();
		expect(operation).toEqual(completed);
		expect(recursiveDelete).toHaveBeenCalledTimes(deletes);
		expect(getOperation).toHaveBeenCalledOnce();
	});

	it('blocks a failed reset from purging under a replacement lock', async () => {
		const { worker, db, lock, getOperation, enqueue, recursiveDelete } = await setup();
		enqueue.mockRejectedValueOnce(new Error('lost enqueue acknowledgement'));
		await expect(worker()).rejects.toThrow('lost enqueue acknowledgement');
		db.setDocSnapshot(lockPath, { operationId: 'reset-2' });
		getOperation.mockResolvedValue([{ done: true }]);
		await expect(worker()).rejects.toThrow('Another yearly reset');
		expect(recursiveDelete).not.toHaveBeenCalled();
		expect(lock.delete).toHaveBeenCalledOnce();
	});

	it('ignores a late task after the launch was recorded as failed', async () => {
		const { worker, operation, db, enqueue } = await setup({ status: 'failed', stage: 'enqueue-failed' });
		db.setDocSnapshot(lockPath, {}, false);
		await worker();
		expect(operation).toMatchObject({ status: 'failed', stage: 'enqueue-failed' });
		expect(db.exportDocuments).not.toHaveBeenCalled();
		expect(enqueue).not.toHaveBeenCalled();
	});

	it('reclaims the lock before retrying a failed backup poll', async () => {
		const { worker, operation, getOperation, enqueue, lock } = await setup({
			backupOperationName: backupName,
		});
		getOperation.mockRejectedValueOnce(new Error('temporary RPC failure'));
		await expect(worker()).rejects.toThrow('temporary RPC failure');
		expect(operation).toMatchObject({ status: 'failed', stage: 'failed' });
		expect(lock.delete).toHaveBeenCalledOnce();
		await worker();
		expect(lock.create).toHaveBeenCalledWith(expect.objectContaining(task.data));
		expect(enqueue).toHaveBeenCalledOnce();
		expect(operation['status']).toBe('backing-up');
	});

	it.each([undefined, null, 'invalid', new Date(Number.NaN)])(
		'rejects an invalid creation timestamp (%s) without extending the budget',
		async (createdAt) => {
			const { worker, db, enqueue, recursiveDelete } = await setup({
				createdAt,
			});
			await expect(worker()).rejects.toThrow('invalid createdAt');
			expect(db.exportDocuments).not.toHaveBeenCalled();
			expect(enqueue).not.toHaveBeenCalled();
			expect(recursiveDelete).not.toHaveBeenCalled();
		},
	);
});

describe('owner worker seasonal restrictions', () => {
	it('creates only missing slots even outside the seasonal window', async () => {
		const slot = fc.record({
			exists: fc.boolean(),
			maxSlots: fc.integer({ min: 1, max: 500 }),
			enabled: fc.boolean(),
		});
		const check = fc.asyncProperty(
			fc.array(slot, { minLength: 1, maxLength: 10 }),
			fc.boolean(),
			async (records, open) => {
				const slots = records.map(({ maxSlots, enabled }, i) => ({
					programYear: 2026,
					dateTime: new Date(
						Date.UTC(2026, 11, 10 + i, 18),
					).toISOString(),
					maxSlots,
					enabled,
				}));
				const { worker, operation, db } = await setup(
					{
						operation: 'initialize-schedule',
						programYear: 2026,
						slots,
					},
					open,
				);
				if (!open) vi.setSystemTime(new Date('2026-11-15T12:00:00Z'));
				const create = vi.fn(),
					close = vi.fn();
				db.getAll.mockResolvedValue(records);
				const { collection, getAll, runTransaction } = db;
				db.module.firestore.mockReturnValue({
					collection,
					getAll,
					runTransaction,
					bulkWriter: () => ({ create, close }),
				});
				await worker();
				const missing = slots.filter((_, i) => !records[i].exists);
				expect(operation).toMatchObject({
					status: 'succeeded',
					result: {
						created: missing.length,
						skipped: slots.length - missing.length,
					},
				});
				expect(create.mock.calls.map(([, data]) => data)).toEqual(
					missing.map((slot) =>
						expect.objectContaining({
							...slot,
							dateTime: new Date(slot.dateTime),
							slotsReserved: 0,
						}),
					),
				);
				expect(close).toHaveBeenCalledOnce();
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 12,
			examples: [
				[[{ exists: false, maxSlots: 20, enabled: true }], false],
				[
					[
						{ exists: false, maxSlots: 10, enabled: true },
						{ exists: true, maxSlots: 12, enabled: false },
					],
					true,
				],
			],
		});
	});
	it.each(['yearly-reset', 'rebuild-checkin-stats'])(
		'rejects %s after the seasonal window closes',
		async (type) => {
			const { worker, operation, recursiveDelete, db } = await setup(
				{ operation: type },
				false,
			);
			await expect(worker()).rejects.toThrow('execution window closed');
			expect(operation['status']).toBe('failed');
			expect(recursiveDelete).not.toHaveBeenCalled();
			expect(db.exportDocuments).not.toHaveBeenCalled();
		},
	);
});
