import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';

const now = new Date('2026-09-01T12:00:00Z');
const options = { seed: 20261213, numRuns: 12 };
type Worker = typeof import('../../../src/fn/ownerOperationWorker');

describe('owner operation worker', () => {
	const db = createBackgroundAdminMock();
	const set = vi.fn(),
		close = vi.fn(),
		queue = vi.fn();
	const ref = db.getDocRef('ownerOperations/job');
	const task = { data: { operationId: 'job' } };
	let worker: Worker['default'];
	beforeEach(async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(now);
		vi.resetModules();
		vi.doMock('firebase-admin', () => db.module);
		vi.doMock('firebase-admin/functions', () => ({
			getFunctions: vi.fn(),
		}));
		vi.doMock('../../../src/fn/queueReminderEmails', () => ({
			default: queue,
		}));
		worker = (
			await vi.importActual<Worker>(
				'../../../src/fn/ownerOperationWorker',
			)
		).default;
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	function arrange(
		operation: string,
		overrides: Record<string, unknown> = {},
	): Record<string, unknown> {
		vi.clearAllMocks();
		const record: Record<string, unknown> = {
			operation,
			status: 'queued',
			stage: 'queued',
			projectId: 'santas-workshop-test',
			programYear: 2025,
			actorUid: 'owner-1',
			counts: {},
			progress: {},
			createdAt: now,
			...overrides,
		};
		db.setDocSnapshot('ownerOperations/job', record);
		ref.set.mockImplementation((update: object) => {
			Object.assign(record, update);
		});
		db.setDocSnapshot('ownerOperationLocks/' + operation, task.data);
		db.module.firestore.mockReturnValue({
			collection: db.collection,
			getAll: db.getAll,
			runTransaction: db.runTransaction,
			bulkWriter: () => ({ set, close }),
		});
		return record;
	}
	const reminder = 'queue-reminder-emails';
	const release = db.getDocRef('ownerOperationLocks/' + reminder).delete;
	it('accounts for the reminder queue outcome and releases its own lock exactly once', async () => {
		const count = fc.integer({ min: 0, max: 500 });
		const check = fc.asyncProperty(
			count,
			count,
			count,
			fc.boolean(),
			async (success, failed, skipped, unavailable) => {
				const record = arrange(reminder, {
					counts: unavailable
						? {}
						: { eligibleRegistrations: success + failed + skipped },
				});
				if (unavailable) {
					const errorMessage = 'queue unavailable';
					queue.mockRejectedValueOnce(new Error(errorMessage));
					await expect(worker(task)).rejects.toThrow(errorMessage);
					expect(record).toMatchObject({
						status: 'failed',
						stage: 'failed',
						errorMessage,
					});
				} else {
					queue.mockResolvedValueOnce({ success, failed });
					await worker(task);
					expect(record).toMatchObject({
						status: 'succeeded',
						stage: 'completed',
						result: { queued: success, failed, skipped },
					});
				}
				expect(queue).toHaveBeenCalledExactlyOnceWith(2025);
				expect(release).toHaveBeenCalledOnce();
				expect(ref.set).toHaveBeenLastCalledWith(
					expect.objectContaining({ status: record['status'] }),
					{ merge: true },
				);
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				[3, 1, 1, false],
				[0, 0, 0, true],
			],
		});
	});
	it('releases completed work without rerunning it', async () => {
		arrange(reminder, { status: 'succeeded' });
		await worker(task);
		expect(release).toHaveBeenCalledOnce();
		expect(ref.set).not.toHaveBeenCalled();
		expect(queue).not.toHaveBeenCalled();
	});
	it('identifies the missing operation', async () => {
		await expect(
			worker({ data: { operationId: 'missing' } }),
		).rejects.toThrow('Owner operation missing does not exist.');
	});
	it('repairs only unchecked existing registrations, including check-ins keyed by customer ID', async () => {
		const status = fc.constantFrom(
			'checked',
			'unchecked',
			'missing',
			'onsite',
		);
		const check = fc.asyncProperty(
			fc.array(status, { maxLength: 15 }),
			fc.boolean(),
			async (states, useDocId) => {
				const record = arrange('repair-checkin-flags');
				const expected: string[] = [];
				const docs = states.map((state, i) => {
					const id = state === 'onsite' ? 'onsite' : 'customer-' + i;
					const path = 'registrations/' + id;
					db.setDocSnapshot(
						path,
						{ hasCheckedIn: state === 'checked' },
						state !== 'missing',
					);
					if (state === 'unchecked') expected.push(path);
					return useDocId
						? { id, data: {} }
						: { id: 'scan-' + i, data: { customerId: id } };
				});
				db.setCollectionDocs('checkins', docs);
				await worker(task);
				expect(set.mock.calls).toEqual(
					expected.map((path) => [
						db.getDocRef(path),
						{ hasCheckedIn: true },
						{ merge: true },
					]),
				);
				expect(close).toHaveBeenCalledOnce();
				expect(record).toMatchObject({
					status: 'succeeded',
					result: { repaired: expected.length },
				});
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				[['checked', 'unchecked', 'missing', 'onsite'], false],
				[['unchecked'], true],
			],
		});
	});
	it('does not report a repair as successful if an individual write fails after queuing', async () => {
		const record = arrange('repair-checkin-flags');
		db.setCollectionDocs('checkins', [{ id: 'first', data: {} }, { id: 'second', data: {} }]);
		db.setDocSnapshot('registrations/first', { hasCheckedIn: false });
		db.setDocSnapshot('registrations/second', { hasCheckedIn: false });
		const failure = new Error('Repair was rejected');
		set.mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined);
		await expect(worker(task)).rejects.toThrow(failure.message);
		expect(close).toHaveBeenCalledOnce();
		expect(record).toMatchObject({ status: 'failed', errorMessage: failure.message });
		expect(record).not.toHaveProperty('result');
	});

	it('repairs a shopper only once across pages of visits and excludes on-site and missing registrations', async () => {
		const record = arrange('repair-checkin-flags');
		const rows = Array.from({ length: 260 }, (_, n) => {
			const id = 'shopper-' + n;
			db.setDocSnapshot('registrations/' + id, { hasCheckedIn: false }, n !== 250);
			return { id, data: {} };
		});
		db.setCollectionDocs('checkins', [
			...rows, { id: 'onsite', data: {} }, { id: 'again', data: { customerId: 'shopper-0' } },
		]);
		await worker(task);
		expect(record).toMatchObject({ status: 'succeeded', result: { repaired: 259 } });
		expect(set.mock.calls.map(([ref]) => ref.path)).toEqual(
			rows.filter(({ id }) => id !== 'shopper-250').map(({ id }) => 'registrations/' + id),
		);
	});

	it('keeps the lock until the last write settles when a stats update is rejected', async () => {
		const operation = 'rebuild-checkin-stats';
		const record = arrange(operation);
		const lock = db.getDocRef('ownerOperationLocks/' + operation);
		const visit = db.getDocRef('checkins/first');
		db.getCollectionRef('checkins').get.mockResolvedValue({
			docs: [{ ref: visit, data: () => ({ checkInDateTime: { toDate: () => new Date('2025-12-11T01:00Z') } }) }],
		});
		const pending = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		set.mockRejectedValueOnce(new Error('Stats update refused')).mockImplementationOnce(() => {
			started.resolve();
			return pending.promise;
		});
		const run = worker(task);
		await started.promise;
		expect(record).toHaveProperty('status', 'running');
		expect(lock.delete).not.toHaveBeenCalled();
		pending.resolve();
		await expect(run).rejects.toThrow('Stats update refused');
		expect(record).toMatchObject({ status: 'failed', errorMessage: 'Stats update refused' });
		expect(lock.delete).toHaveBeenCalledOnce();
	});

	it('rebuilds Denver check-in totals from only the selected year', async () => {
		const visit = fc.record({
			children: fc.nat(12),
			registered: fc.boolean(),
			modifiedAtCheckIn: fc.boolean(),
		});
		const check = fc.asyncProperty(
			fc.array(visit, { minLength: 1, maxLength: 8 }),
			async (visits) => {
				const record = arrange('rebuild-checkin-stats');
				const docs = visits.map((stats, i) => ({
					ref: db.getDocRef('checkins/' + i),
					data: () => ({
						stats,
						checkInDateTime: new Date('2025-12-11T01:00:00Z'),
						registrationCode: stats.registered ? 'ABC' : 'onsite',
					}),
				}));
				db.getCollectionRef('checkins').get.mockResolvedValue({
					docs: [
						...docs,
						{
							data: () => ({
								checkInDateTime: new Date(
									'2024-12-11T01:00:00Z',
								),
							}),
						},
						{ data: () => ({}) },
					],
				});
				await worker(task);
				expect(set).toHaveBeenCalledTimes(docs.length + 1);
				for (const doc of docs)
					expect(set).toHaveBeenCalledWith(
						doc.ref,
						{ inStats: true },
						{ merge: true },
					);
				const bucket = {
					dateKey: '2025-12-10',
					customerCount: visits.length,
					childCount: visits.reduce((n, v) => n + v.children, 0),
					pregisteredCount: visits.filter((v) => v.registered).length,
					modifiedCount: visits.filter((v) => v.modifiedAtCheckIn)
						.length,
				};
				expect(set).toHaveBeenCalledWith(
					db.getDocRef('stats/checkin-2025'),
					expect.objectContaining({
						dateTimeCount: [expect.objectContaining(bucket)],
					}),
					{ merge: false },
				);
				expect(record).toMatchObject({
					status: 'succeeded',
					result: { records: visits.length },
				});
			},
		);
		await fc.assert(check, options);
	});
	it('exports only eligible emails privately and expires files older than seven days', async () => {
		const check = fc.asyncProperty(
			fc.constantFrom('registered', 'marketing'),
			fc.integer({ min: 0, max: 30 }),
			async (group, days) => {
				const record = arrange('export-' + group + '-emails');
				const emailAddress = 'elf@example.com';
				const data = {
					emailAddress,
					firstName: 'Buddy',
					lastName: 'Elf',
					zipCode: '80205',
					registrationSubmittedOn: now,
				};
				const rows = [{ id: 'user-1', data }];
				db.setCollectionDocs('users', rows);
				db.setCollectionDocs('registrations', [
					...rows,
					{
						id: 'incomplete',
						data: { emailAddress: 'incomplete@example.com' },
					},
				]);
				const previous = db.getFileRef('owner-exports/previous.csv');
				const day = 86400000;
				previous.getMetadata.mockResolvedValue([
					{
						timeCreated: new Date(
							now.getTime() - days * day,
						).toISOString(),
					},
				]);
				db.module.storage.mockReturnValue({
					bucket: () => ({
						file: db.getFileRef,
						getFiles: async () => [[previous]],
					}),
				});
				await worker(task);
				const exportPath = 'owner-exports/' + group + '/job.csv';
				const { save } = db.getFileRef(exportPath);
				expect(save).toHaveBeenCalledWith(
					expect.stringContaining(emailAddress),
					expect.objectContaining({
						contentType: 'text/csv; charset=utf-8',
						resumable: false,
						metadata: expect.objectContaining({
							cacheControl: 'private, no-store',
						}),
					}),
				);
				expect(save.mock.calls[0][0]).not.toContain(
					'incomplete@example.com',
				);
				expect(record).toMatchObject({
					status: 'succeeded',
					exportPath,
					result: { rows: 1 },
				});
				expect(previous.delete).toHaveBeenCalledTimes(days > 7 ? 1 : 0);
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				['registered', 7],
				['marketing', 8],
			],
		});
	});
});
