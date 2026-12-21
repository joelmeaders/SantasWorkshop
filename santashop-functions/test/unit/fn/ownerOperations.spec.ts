import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLECTION_SCHEMA } from '@santashop/models';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';

type Operations = typeof import('../../../src/fn/ownerOperations');

const opens = Date.parse('2026-01-01T07:00:00Z');
const closes = Date.parse('2026-10-16T06:00:00Z');

describe('owner operation callables', () => {
	const enqueue = vi.fn();
	let db: ReturnType<typeof createBackgroundAdminMock>;

	let operations: Operations;
	beforeEach(async () => {
		db = createBackgroundAdminMock();
		db.setCollectionDocs('tmp_registrationemails', []);
		enqueue.mockReset();
		vi.resetModules();
		vi.doMock('firebase-admin', () => ({
			...db.module,
			app: () => ({ options: { projectId: 'santas-workshop-test' } }),
		}));
		vi.doMock('firebase-admin/functions', () => ({
			getFunctions: () => ({ taskQueue: () => ({ enqueue }) }),
		}));
		operations = await vi.importActual<Operations>(
			'../../../src/fn/ownerOperations',
		);
	});

	const owner = { uid: 'owner-1', token: { owner: true } };
	const january = new Date('2026-01-10T00:00:00Z');

	const preview = (
		operation: string,
		programYear?: number,
		now = january,
		slots?: unknown[],
	): ReturnType<Operations['previewOwnerOperation']> =>
		operations.previewOwnerOperation(
			{
				data: {
					operation,
					...(programYear ? { programYear } : {}),
					...(slots ? { slots } : {}),
				},
				auth: owner,
			} as never,
			now,
		);

	it('previews the yearly reset using the supported queue and retains role-based staff', async () => {
		const getFiles = vi.fn(() => {
			throw new Error('The preview must not list QR objects.');
		});
		db.setCollectionDocs('ownerOperations', [
			{
				id: 'export',
				data: {
					operation: 'export-marketing-emails',
					status: 'succeeded',
					exportPath: 'exports/marketing.csv',
					completedAt: january,
				},
			},
		]);
		db.module.storage.mockReturnValue({
			bucket: () => ({
				file: () => ({ exists: async () => [true] }),
				getFiles,
			}),
		});
		db.listUsers.mockResolvedValue({
			users: [
				{ uid: 'customer' },
				{ uid: 'staff', customClaims: { roles: ['admin'] } },
				{ uid: 'owner', customClaims: { owner: true } },
				{ uid: 'staff-record' },
			],
		});
		db.setDocSnapshot('staff/staff-record', {});
		for (const collection of Object.values(COLLECTION_SCHEMA))
			db.setCollectionCount(collection, 0);
		db.setCollectionCount('tmp_registrationemails', 3);
		db.setCollectionCount('shopperAccess', 2);
		const result = await preview('yearly-reset', 2025);
		expect(result.counts).toMatchObject({ authUsers: 1, emailQueue: 3, shopperAccess: 2 });
		expect(result.counts).not.toHaveProperty('qrImages');
		expect(getFiles).not.toHaveBeenCalled();
		expect(
			Object.keys(result.counts).filter((key) => /queue/i.test(key)),
		).toEqual(['emailQueue']);
		expect(
			db.collection.mock.calls.every(
				([name]) => typeof name === 'string' && name.length > 0,
			),
		).toBe(true);
	});
	it('checks export history in bounded pages and accepts an existing export on a later page', async () => {
		const { assertRecentMarketingExport } = operations;
		const firstPage = Array.from({ length: 100 }, (_, i) => ({
			id: `old-${i}`,
			data: () => ({ status: 'failed' }),
		}));
		const query = db.getCollectionRef('ownerOperations');
		query.get
			.mockResolvedValueOnce({ docs: firstPage })
			.mockResolvedValueOnce({
				docs: [
					{
						id: 'recent',
						data: () => ({
							status: 'succeeded',
							exportPath: 'exports/recent.csv',
							completedAt: january,
						}),
					},
				],
			});
		db.module.storage.mockReturnValue({
			bucket: () => ({
				file: () => ({ exists: async () => [true] }),
			}),
		});
		await expect(
			assertRecentMarketingExport(january),
		).resolves.toBeUndefined();
		expect(query.select).toHaveBeenCalledWith(
			'status',
			'exportPath',
			'completedAt',
			'updatedAt',
		);
		expect(query.limit).toHaveBeenCalledWith(100);
		expect(query.startAfter).toHaveBeenCalledWith(firstPage[99]);
		expect(query.get).toHaveBeenCalledTimes(2);
	});

	it('creates a preview with an independently counted marketing audience', async () => {
		db.setCollectionCount('users', 7);

		const result = await preview('export-marketing-emails');

		expect(result).toMatchObject({
			operation: 'export-marketing-emails',
			projectId: 'santas-workshop-test',
			counts: { users: 7 },
			confirmationPhrase: 'EXPORT MARKETING EMAILS santas-workshop-test',
			seasonRestricted: false,
		});
		expect(
			db.getCollectionRef('ownerOperationPreviews').doc,
		).toHaveBeenCalledTimes(1);
	});

	it('only permits a missing year for a marketing export or flag repair', async () => {
		db.setCollectionCount('users', 7);
		db.setCollectionCount('checkins', 2);
		for (const type of ['export-marketing-emails', 'repair-checkin-flags']) {
			await expect(preview(type)).resolves.toMatchObject({ operation: type });
		}
		for (const type of ['initialize-schedule', 'yearly-reset', 'rebuild-checkin-stats',
			'queue-reminder-emails', 'export-registered-emails']) {
			await expect(preview(type)).rejects.toMatchObject({ code: 'invalid-argument' });
		}
	});

	it('accepts nonempty schedule previews throughout the year, even outside reset season', async () => {
		const slot = {
			programYear: 2026,
			dateTime: '2026-12-10T18:00:00.000Z',
			maxSlots: 20,
			enabled: true,
		};
		await fc.assert(
			fc.asyncProperty(fc.integer({ min: 1, max: 365 }), async (day) => {
				const now = new Date(Date.UTC(2026, 0, day, 12));
				const schedule = (slots: (typeof slot)[]) =>
					preview('initialize-schedule', 2026, now, slots);
				await expect(schedule([slot])).resolves.toMatchObject({
					counts: { requestedSlots: 1 },
					seasonRestricted: false,
				});
				await expect(schedule([])).rejects.toMatchObject({
					code: 'invalid-argument',
				});
			}),
			{
				seed: 20261213,
				numRuns: 24,
				examples: [[10], [289], [319], [365]],
			},
		);
	});
	it('rejects unauthenticated, out-of-season, and malformed previews', async () => {
		await expect(
			operations.previewOwnerOperation(
				{ data: { operation: 'repair-checkin-flags' } } as never,
				january,
			),
		).rejects.toMatchObject({ code: 'unauthenticated' });
		await expect(preview('not-real')).rejects.toMatchObject({
			code: 'invalid-argument',
		});
		await expect(
			preview('rebuild-checkin-stats', 2026, new Date(closes)),
		).rejects.toMatchObject({ code: 'failed-precondition' });
	});

	it('counts submitted registrations separately from shoppers still eligible for a reminder', async () => {
		const count = fc.nat(12);
		const check = fc.asyncProperty(
			count,
			count,
			count,
			async (eligible, queued, drafts) => {
				const registrations = Array.from(
					{ length: eligible + queued + drafts },
					(_, i) => ({
						id: String(i),
						data: {
							qrCodeGeneratedOn: true,
							qrCodeStoragePath: 'qr.png',
							registrationSubmittedOn: i < eligible + queued,
							eventReminderQueuedOn: i < queued,
						},
					}),
				);
				db.setCollectionDocs('registrations', registrations);
				const reminders = await preview('queue-reminder-emails', 2025);
				const exported = await preview(
					'export-registered-emails',
					2025,
				);
				expect(reminders.counts).toMatchObject({
					eligibleRegistrations: eligible,
				});
				expect(exported.counts).toMatchObject({
					registrations: eligible + queued,
				});
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 12,
			examples: [
				[1, 1, 1],
				[0, 0, 0],
			],
		});
	});

	it('returns a normalized operation record and a temporary export URL', async () => {
		const { getOwnerExportUrl, getOwnerOperation } = operations;
		const completedAt = january;
		db.setDocSnapshot('ownerOperations/op-1', {
			operation: 'export-marketing-emails',
			status: 'succeeded',
			projectId: 'santas-workshop-test',
			actorUid: 'owner-1',
			stage: 'completed',
			counts: { users: 7 },
			progress: { rows: 7 },
			result: { message: 'Created 7 row export.' },
			createdAt: completedAt,
			updatedAt: completedAt,
			completedAt,
			slots: [], purgeStartedAt: january,
			exportPath: 'owner-exports/marketing/op-1.csv',
		});
		const exportFile = db.getFileRef(
			'owner-exports/marketing/op-1.csv',
		) as unknown as {
			getSignedUrl: ReturnType<typeof vi.fn>;
		};
		exportFile.getSignedUrl = vi
			.fn()
			.mockResolvedValue(['https://example.test/export']);

		const request = { data: { operationId: ' op-1 ' }, auth: owner } as never;
		const summary = await getOwnerOperation(request);
		expect(summary).toMatchObject({
			operation: 'export-marketing-emails',
			completedAt: completedAt.toISOString(),
		});
		expect(summary).not.toHaveProperty('exportPath');
		expect(summary).not.toHaveProperty('slots');
		expect(summary).not.toHaveProperty('purgeStartedAt');
		await expect(
			getOwnerExportUrl(
				{ data: { operationId: 'op-1' }, auth: owner } as never,
				completedAt,
			),
		).resolves.toMatchObject({ url: 'https://example.test/export' });
	});

	const previewPath = 'ownerOperationPreviews/start';
	const reminder = 'queue-reminder-emails';
	const phrase = 'QUEUE REMINDER EMAILS santas-workshop-test 2025';

	function prepareStart(
		now = january,
		operation = reminder,
	): Record<string, unknown> {
		vi.clearAllMocks();
		const record = {
			actorUid: owner.uid,
			operation,
			projectId: 'santas-workshop-test',
			programYear:
				operation === 'yearly-reset' || operation === reminder
					? 2025
					: 2026,
			counts: operation === reminder ? { eligibleRegistrations: 4 } : {},
			confirmationPhrase: phrase,
			expiresAt: new Date(now.getTime() + 60000),
		};
		db.setDocSnapshot(previewPath, record);
		db.setDocSnapshot('ownerOperationLocks/' + operation, {}, false);
		return record;
	}
	function start(
		now = january,
		confirmationPhrase = phrase,
		recent = true,
	): ReturnType<Operations['startOwnerOperation']> {
		const auth = recent
			? {
					...owner,
					token: { owner: true, auth_time: now.getTime() / 1000 },
				}
			: owner;
		return operations.startOwnerOperation(
			{ data: { previewId: 'start', confirmationPhrase }, auth } as never,
			now,
		);
	}
	it('queues a single locked operation only inside its allowed season', async () => {
		const instants = fc.integer({
			min: opens - 86400000,
			max: Date.parse('2026-12-31T23:59:59Z'),
		});
		const check = fc.asyncProperty(instants, async (instant) => {
			const now = new Date(instant);
			const inSeason = instant >= opens && instant < closes;
			expect(operations.isOwnerOperationSeasonOpen(now)).toBe(inSeason);
			for (const operation of [
				'initialize-schedule',
				'yearly-reset',
				'rebuild-checkin-stats',
				reminder,
			]) {
				prepareStart(now, operation);
				const update = db.getDocRef(previewPath).update;
				const result = start(now);
				if (
					!inSeason &&
					(operation === 'yearly-reset' ||
						operation === 'rebuild-checkin-stats')
				) {
					await expect(result).rejects.toMatchObject({
						code: 'failed-precondition',
						message:
							'This operation is available only from January 1 through October 15.',
					});
					expect(enqueue).not.toHaveBeenCalled();
					expect(update).not.toHaveBeenCalled();
					continue;
				}
				const { status, operationId } = await result;
				expect(status).toBe('queued');
				expect(update).toHaveBeenCalledExactlyOnceWith({
					consumedAt: now,
				});
				expect(
					db.getDocRef('ownerOperationLocks/' + operation).create,
				).toHaveBeenCalledWith({ operationId, createdAt: now });
				expect(enqueue).toHaveBeenCalledExactlyOnceWith({
					operationId,
				});
			}
		});
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 40,
			examples: [
				[opens - 1],
				[opens],
				[closes - 1],
				[closes],
				[Date.parse('2026-11-15T12:00:00Z')],
				[Date.parse('2026-12-31T12:00:00Z')],
			],
		});
	});
	it('rejects invalid previews before consuming them or sending any task', async () => {
		const valid = prepareStart();
		const preview = db.getDocRef(previewPath);
		await expect(start(january, phrase, false)).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		const auth = { ...owner, token: { owner: true, auth_time: january.getTime() / 1000 } };
		for (const data of [
			{ previewId: 123, confirmationPhrase: phrase },
			{ previewId: 'start', confirmationPhrase: [phrase] },
			{ previewId: 'start', confirmationPhrase: phrase, operation: 'yearly-reset' },
		]) {
			await expect(operations.startOwnerOperation({ data, auth } as never, january))
				.rejects.toMatchObject({ code: 'invalid-argument' });
		}
		await expect(start(january, 'WRONG')).rejects.toMatchObject({
			code: 'invalid-argument',
		});
		for (const [change, code] of [
			[{ actorUid: 'owner-2' }, 'permission-denied'],
			[{ projectId: 'other' }, 'permission-denied'],
			[{ consumedAt: january }, 'already-exists'],
			[{ expiresAt: january }, 'deadline-exceeded'],
			[
				{ expiresAt: new Date(january.getTime() - 1) },
				'deadline-exceeded',
			],
		] as const) {
			db.setDocSnapshot(previewPath, { ...valid, ...change });
			await expect(start()).rejects.toMatchObject({ code });
		}
		db.setDocSnapshot(previewPath, valid);
		db.setDocSnapshot('ownerOperationLocks/' + reminder, {
			operationId: 'existing',
		});
		await expect(start()).rejects.toMatchObject({ code: 'aborted' });
		db.setDocSnapshot(previewPath, {}, false);
		await expect(start()).rejects.toMatchObject({ code: 'not-found' });
		expect(preview.update).not.toHaveBeenCalled();
		expect(enqueue).not.toHaveBeenCalled();
	});
	it('marks the operation failed and releases its lock when the queue rejects it', async () => {
		prepareStart();
		enqueue.mockImplementationOnce(({ operationId }: { operationId: string }) => {
			db.setDocSnapshot('ownerOperations/' + operationId, { operation: reminder, status: 'queued' });
			db.setDocSnapshot('ownerOperationLocks/' + reminder, { operationId });
			throw new Error('queue down');
		});
		await expect(start()).rejects.toMatchObject({ code: 'internal' });
		const [{ operationId }] = enqueue.mock.calls[0];
		expect(
			db.getDocRef('ownerOperations/' + operationId).set,
		).toHaveBeenCalledWith(
			expect.objectContaining({
				status: 'failed',
				stage: 'enqueue-failed',
			}),
			{ merge: true },
		);
		expect(
			db.getDocRef('ownerOperationLocks/' + reminder).delete,
		).toHaveBeenCalledOnce();
	});

	it('preserves a replacement lock when task submission fails after ownership changes', async () => {
		prepareStart();
		const path = 'ownerOperationLocks/' + reminder;
		enqueue.mockImplementationOnce(({ operationId }: { operationId: string }) => {
			db.setDocSnapshot('ownerOperations/' + operationId, { operation: reminder, status: 'queued' });
			db.setDocSnapshot(path, { operationId: 'replacement' });
			throw new Error('queue down');
		});
		await expect(start()).rejects.toMatchObject({ code: 'internal' });
		expect(db.getDocRef(path).delete).not.toHaveBeenCalled();
	});

	it('keeps a running reset and its lock when only the enqueue acknowledgement was lost', async () => {
		const operation = 'yearly-reset';
		prepareStart(january, operation);
		const path = 'ownerOperationLocks/' + operation;
		enqueue.mockImplementationOnce(({ operationId }: { operationId: string }) => {
			db.setDocSnapshot('ownerOperations/' + operationId, { operation, status: 'running' });
			db.setDocSnapshot(path, { operationId });
			throw new Error('response lost');
		});
		const { operationId } = await start();
		expect(db.getDocRef('ownerOperations/' + operationId).set).not.toHaveBeenCalled();
		expect(db.getDocRef(path).delete).not.toHaveBeenCalled();
	});

	it('allows a statistics rebuild preview in the extended October window', async () => {
		db.setCollectionCount('checkins', 2);
		await expect(
			preview('rebuild-checkin-stats', 2026, new Date(closes - 1)),
		).resolves.toMatchObject({
			seasonRestricted: true,
			counts: { checkins: 2 },
		});
	});

	it('guards operation lookups and requires a completed export', async () => {
		const { getOwnerExportUrl, getOwnerOperation } = operations;
		await expect(
			getOwnerOperation({
				data: { operationId: '' },
				auth: owner,
			} as never),
		).rejects.toMatchObject({ code: 'invalid-argument' });
		await expect(
			getOwnerOperation({
				data: { operationId: 'missing' },
				auth: owner,
			} as never),
		).rejects.toMatchObject({ code: 'not-found' });
		db.setDocSnapshot('ownerOperations/no-export', {
			operation: 'export-marketing-emails',
			status: 'failed',
			projectId: 'santas-workshop-test',
			actorUid: 'owner-1',
			counts: {},
			progress: {},
			stage: 'failed',
			createdAt: new Date(),
			updatedAt: new Date(),
		});
		await expect(
			getOwnerExportUrl({
				data: { operationId: 'no-export' },
				auth: owner,
			} as never),
		).rejects.toMatchObject({ code: 'failed-precondition' });
	});
});
