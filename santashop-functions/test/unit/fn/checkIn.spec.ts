import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { createRegistration } from '../../fixtures/factories';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createCheckInAdminMock,
	type CheckInAdminMock,
	loadCheckInAdminHandlers,
	recordCheckInCreateConflictAttemptMock,
	recordCheckInRaceAttemptMock,
} from '../helpers/checkin-admin.unit-helper';
import { PROGRAM_YEAR } from '../../../src/utility/runtime-config';

describe('shopper check-in', () => {
	let db: CheckInAdminMock;

	let handlers: Awaited<ReturnType<typeof loadCheckInAdminHandlers>>;
	beforeEach(async () => {
		db = createCheckInAdminMock();

		recordCheckInCreateConflictAttemptMock.mockReset();
		recordCheckInRaceAttemptMock.mockReset();
		handlers = await loadCheckInAdminHandlers(db);
	});

	const method = fc.constantFrom('manual' as const, 'camera' as const);
	const roles = ['admin', 'checkin'];
	const source = 'registrations/test-user-123';
	const request = (
		registration: ReturnType<typeof createRegistration>,
		inputMethod: 'camera' | 'manual' = 'manual',
	) => createCallableRequest({ registration, inputMethod }, { roles });
	describe.each(['checkIn', 'checkInWithEdit'] as const)('%s', (handler) => {
		const run = (
			...args: Parameters<typeof handlers.checkIn>
		): ReturnType<typeof handlers.checkIn> => handlers[handler](...args);

		const staffRoles =
			handler === 'checkIn' ? ['admin', 'checkin'] : ['checkin'];
		it('explains disabled accounts and prior review cancellations without issuing a ticket', async () => {
			const registration = createRegistration();
			await fc.assert(
				fc.asyncProperty(
					method,
					fc.boolean(),
					fc.uuid(),
					async (inputMethod, disabled, uid) => {
						const cancellationLogId = 'review-cancellation';
						const state = disabled
							? { registrationSubmittedOn: new Date() }
							: { cancelledOn: new Date(), cancellationLogId };
						db.setDocSnapshot('registrations/test-user-123', {
							...registration,
							...state,
						});
						db.setDocSnapshot('shopperAccess/test-user-123', {
							disabled,
						});
						db.setDocSnapshot(
							'cancellations/' + cancellationLogId,
							{ originalSubmittedOn: new Date() },
						);
						const request = createCallableRequest(
							{ registration, inputMethod },
							{ roles: ['checkin'], uid },
						);
						const guidance = disabled
							? 'Contact a supervisor or DSCS board member.'
							: 'children are registered under a different account';
						await expect(run(request)).rejects.toMatchObject({
							code: 'failed-precondition',
							message: expect.stringContaining(guidance),
						});
						expect(db.transactionCreate).not.toHaveBeenCalled();
						expect(db.transactionSet).not.toHaveBeenCalled();
					},
				),
				{
					seed: 20261213,
					numRuns: 12,
					examples: [
						['manual', true, 'staff-1'],
						['manual', false, 'staff-1'],
					],
				},
			);
		});
		it('rejects unsupported scan methods for authorized staff', async () => {
			const invalid = fc
				.string()
				.filter((value) => !['camera', 'manual'].includes(value));
			await fc.assert(
				fc.asyncProperty(invalid, async (inputMethod) => {
					const request = createCallableRequest(
						{ registration: createRegistration(), inputMethod },
						handler === 'checkIn'
							? { roles: ['checkin'] }
							: { owner: true },
					);
					await expect(run(request)).rejects.toMatchObject({
						code: 'invalid-argument',
					});
				}),
				{
					seed: 20261213,
					numRuns: 15,
					examples: [['keyboard'], ['barcode']],
				},
			);
		});
		it('records a race attempt and returns an already-exists error without a second write', async () => {
			const inputMethod = handler === 'checkIn' ? 'camera' : 'manual';
			const registration = {
				...createRegistration(),
				registrationSubmittedOn: new Date(),
			};
			db.setDocSnapshot('registrations/test-user-123', registration);
			db.setDocSnapshot('checkins/test-user-123', {
				customerId: 'test-user-123',
			});
			recordCheckInRaceAttemptMock.mockResolvedValue({ blocked: true });

			await expect(
				run(
					createCallableRequest(
						{
							registration,
							inputMethod,
						},
						{
							roles: staffRoles,
							uid: 'staff-1',
						},
					),
				),
			).rejects.toMatchObject({
				code: 'already-exists',
				details: { blocked: true },
			});
			expect(recordCheckInRaceAttemptMock).toHaveBeenCalledWith(
				expect.objectContaining({ qrcode: registration.qrcode }),
				'staff-1',
				inputMethod,
			);
			expect(db.transactionCreate).not.toHaveBeenCalled();
		});

		it('records only create conflicts as duplicate scans and preserves the original failure otherwise', async () => {
			const report = recordCheckInCreateConflictAttemptMock;

			await fc.assert(
				fc.asyncProperty(
					fc.boolean(),
					method,
					fc.boolean(),
					async (conflict, inputMethod, evidenced) => {
						const message = conflict
							? 'conflict'
							: 'Transaction is invalid or closed.';
						db.runTransaction.mockRejectedValue({
							code: conflict ? 6 : 3,
							message,
						});
						const details = evidenced
							? { disposition: 'duplicate-accidental' }
							: undefined;
						report.mockReset().mockResolvedValue(details);
						const request = createCallableRequest(
							{ registration: createRegistration(), inputMethod },
							{
								roles: staffRoles,
								uid: 'staff-4',
							},
						);
						await expect(run(request)).rejects.toMatchObject(
							conflict
								? {
										code: 'already-exists',
										...(details
											? { details }
											: { message }),
									}
								: { code: 'internal', message },
						);
						if (conflict)
							expect(report).toHaveBeenCalledExactlyOnceWith(
								'test-user-123',
								'staff-4',
								inputMethod,
							);
						else expect(report).not.toHaveBeenCalled();
					},
				),
				{ seed: 20261213, numRuns: 20 },
			);
		});
	});
	const stored = {
		...createRegistration(),
		registrationSubmittedOn: new Date(),
	};
	const child = stored.children?.[0];
	if (!child) throw new Error('Missing child in registration fixture');
	it('rejects unauthorized scans, incomplete records and stale tickets without writing', async () => {
		const { checkIn, checkInWithEdit, onSiteRegistration } = handlers;
		const denied = { code: 'permission-denied' };
		const empty = createRegistration({ children: [] });
		const onsite = { ...empty, mutationId: 'onsite-test-1' };
		for (const scan of [checkIn, checkInWithEdit]) {
			await expect(
				scan(createCallableRequest(stored, { roles: [] })),
			).rejects.toMatchObject(denied);
			await expect(scan(request(empty))).rejects.toMatchObject({
				code: 'failed-precondition',
				message: '-11',
			});
		}
		await expect(
			onSiteRegistration(createCallableRequest(onsite)),
		).rejects.toMatchObject({ ...denied, message: '-99' });
		await expect(
			onSiteRegistration(createCallableRequest(onsite, { roles })),
		).rejects.toMatchObject({ code: 'failed-precondition' });
		await expect(
			onSiteRegistration(
				createCallableRequest(createRegistration(), { roles }) as never,
			),
		).rejects.toMatchObject({ code: 'invalid-argument' });
		await expect(checkIn(request(stored))).rejects.toMatchObject({
			code: 'not-found',
		});
		db.setDocSnapshot(source, { ...stored, qrcode: 'authoritative-code' });
		await expect(checkIn(request(stored, 'camera'))).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		db.setDocSnapshot(source, { ...stored, cancelledOn: new Date() });
		await expect(checkInWithEdit(request(stored))).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		expect(db.transactionCreate).not.toHaveBeenCalled();
		expect(db.transactionSet).not.toHaveBeenCalled();
	});
	it('rejects children aged twelve and up in the authoritative, edited and on-site records', async () => {
		const check = fc.asyncProperty(
			fc.integer({ min: 12, max: 20 }),
			method,
			async (age, inputMethod) => {
				const dateOfBirth = new Date(PROGRAM_YEAR - age, 11, 31);
				const invalid = createRegistration({
					children: [{ ...child, dateOfBirth }],
				});
				const error = { code: 'invalid-argument' };
				db.setDocSnapshot(source, {
					...stored,
					children: invalid.children,
				});
				await expect(
					handlers.checkIn(request(stored, inputMethod)),
				).rejects.toMatchObject(error);
				db.setDocSnapshot(source, stored);
				await expect(
					handlers.checkInWithEdit(request(invalid, inputMethod)),
				).rejects.toMatchObject(error);
				const onsite = { ...invalid, mutationId: 'onsite-test-1' };
				await expect(
					handlers.onSiteRegistration(
						createCallableRequest(onsite, { roles }),
					),
				).rejects.toMatchObject(error);
				expect(db.transactionCreate).not.toHaveBeenCalled();
				expect(db.transactionSet).not.toHaveBeenCalled();
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 10,
			examples: [[12, 'manual']],
		});
	});
	it('counts stored children for scans, edited children for corrections, and new families for walk-ins', async () => {
		const check = fc.asyncProperty(
			fc.integer({ min: 1, max: 6 }),
			method,
			fc.uuid(),
			async (count, inputMethod, mutationId) => {
				const children = Array.from({ length: count }, (_, i) => ({
					...child,
					id: i + 1,
					dateOfBirth: new Date(PROGRAM_YEAR - 4, 11, i + 1),
				}));
				const family = createRegistration({ children });
				const extra = {
					...child,
					id: count + 1,
					firstName: 'Untrusted',
					dateOfBirth: new Date(PROGRAM_YEAR - 12, 11, 31),
				};
				const {
					transactionCreate: create,
					transactionSet: set,
					getDocRef: doc,
				} = db;
				const stats = doc('stats/checkin-' + PROGRAM_YEAR);
				const assertCounts = (
					pregisteredCount: number,
					modifiedCount: number,
				): void => {
					const bucket = {
						customerCount: 1,
						childCount: count,
						pregisteredCount,
						modifiedCount,
					};
					expect(set).toHaveBeenCalledWith(
						stats,
						expect.objectContaining({
							dateTimeCount: [expect.objectContaining(bucket)],
						}),
						{ merge: false },
					);
				};
				const flag = (): void => {
					expect(set).toHaveBeenCalledWith(
						doc(source),
						{ hasCheckedIn: true },
						{ merge: true },
					);
				};
				db.setDocSnapshot(source, { ...stored, children });
				const tampered = createRegistration({
					children: [...children, extra],
				});
				expect(
					await handlers.checkIn(request(tampered, inputMethod)),
				).toBe(count);
				expect(create).toHaveBeenCalledWith(
					doc('checkins/test-user-123'),
					expect.objectContaining({
						customerId: 'test-user-123',
						stats: expect.objectContaining({
							children: count,
							ageGroup35: count,
							ageGroup911: 0,
						}),
					}),
				);
				flag();
				assertCounts(1, 0);
				create.mockClear();
				set.mockClear();
				db.setDocSnapshot(source, stored);
				expect(
					await handlers.checkInWithEdit(
						request(family, inputMethod),
					),
				).toBe(count);
				expect(create).toHaveBeenCalledTimes(2);
				expect(create).toHaveBeenCalledWith(
					doc('editedregistrations/test-user-123'),
					expect.anything(),
				);
				flag();
				assertCounts(1, 1);
				create.mockClear();
				set.mockClear();
				const onsite = { ...family, mutationId, uid: 'ignored-input' };
				expect(
					await handlers.onSiteRegistration(
						createCallableRequest(onsite, { roles: ['checkin'] }),
					),
				).toBe(count);
				expect(create).toHaveBeenCalledTimes(3);
				expect(create).toHaveBeenCalledWith(
					doc('onsiteregistrations/generated-onsite-id'),
					expect.objectContaining({ uid: 'generated-onsite-id' }),
				);
				assertCounts(0, 1);
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 12,
			examples: [
				[1, 'camera', 'onsite-test-1'],
				[2, 'manual', 'onsite-test-2'],
			],
		});
	});
	it('preserves an on-site persistence conflict', async () => {
		const conflict = { message: 'On-site record already exists.' };
		db.runTransaction.mockRejectedValue({
			status: 'already-exists',
			...conflict,
		});
		const onsite = { ...createRegistration(), mutationId: 'onsite-test-1' };
		await expect(
			handlers.onSiteRegistration(
				createCallableRequest(onsite, { owner: true }),
			),
		).rejects.toMatchObject({ code: 'already-exists', ...conflict });
	});
});
