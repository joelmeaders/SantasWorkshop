import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createAccountAdminMock,
	generateIdMock,
	generateQrCodeMock,
	type AccountAdminMock,
	loadAccountRegistrationHandlers,
	replaceQrCodeWithCancelledMock,
} from '../helpers/account-registration.unit-helper';

describe('undoRegistration handler', () => {
	let adminMock: AccountAdminMock;

	const uid = 'user-4';
	const mutationId = 'cancel-user-0001';
	const receipt = 'registrations/' + uid + '/mutationReceipts/' + mutationId;
	let handlers: Awaited<ReturnType<typeof loadAccountRegistrationHandlers>>;
	const cancel = (): ReturnType<typeof handlers.undoRegistration> =>
		handlers.undoRegistration(
			createCallableRequest({ mutationId }, { uid }),
		);
	beforeEach(async () => {
		adminMock = createAccountAdminMock();
		generateIdMock.mockReset().mockReturnValue('ZXCV2345');
		generateQrCodeMock.mockReset().mockResolvedValue(undefined);
		replaceQrCodeWithCancelledMock.mockReset().mockResolvedValue(undefined);
		handlers = await loadAccountRegistrationHandlers(adminMock);
		adminMock.setDocSnapshot('_testConfig/publicParameters', {
			admin: { allowCancelRegistration: true },
		});
		adminMock.setDocSnapshot(receipt, {}, false);
	});

	it('cancels once and preserves the QR artifact across the ticket, audit record and email', async () => {
		const { transactionSet, transactionDelete, transactionCreate } =
			adminMock;
		const code = fc.stringMatching(/^[A-Z2-9]{8}$/);
		await fc.assert(
			fc.asyncProperty(
				code,
				fc.uuid(),
				fc.option(fc.boolean(), { nil: undefined }),
				async (qrcode, file, includedInCounts) => {
					const qrCodeStoragePath =
						'registrations/user-4/' + file + '.png';
					const dateTimeSlot = {
						id: 'slot-1',
						dateTime: '2025-12-10T18:00:00.000Z',
					};
					transactionDelete.mockClear();
					transactionSet.mockClear();
					transactionCreate.mockClear();
					adminMock.setDocSnapshot('registrations/user-4', {
						uid,
						qrcode,
						firstName: 'Customer',
						emailAddress: 'customer@example.com',
						qrCodeStoragePath,
						dateTimeSlot,
						registrationSubmittedOn: new Date(
							'2025-12-01T00:00:00Z',
						),
						includedInCounts,
					});
					await expect(cancel()).resolves.toBe(true);
					expect(transactionDelete).toHaveBeenCalledOnce();
					expect(transactionCreate).toHaveBeenCalledTimes(2);
					expect(transactionCreate).toHaveBeenCalledWith(
						expect.objectContaining({
							path: 'tmp_registrationemails/generated-id',
						}),
						expect.objectContaining({
							registrationUid: uid,
							queueSource: 'registration-cancellation',
							code: qrcode,
						}),
					);
					expect(transactionSet).toHaveBeenCalledWith(
						expect.objectContaining({
							path: 'registrations/user-4',
						}),
						expect.objectContaining({
							qrcode,
							qrCodeStoragePath,
							includedInCounts: false,
							previousDateTimeSlot: dateTimeSlot,
						}),
					);
					expect(transactionSet).toHaveBeenCalledWith(
						expect.objectContaining({
							path: 'cancellations/generated-id',
						}),
						expect.objectContaining({
							supersededConfirmationCode: qrcode,
							replacementConfirmationCode: qrcode,
							supersededQrCodeStoragePath: qrCodeStoragePath,
							replacementQrCodeStoragePath: qrCodeStoragePath,
						}),
					);
					expect(generateQrCodeMock).not.toHaveBeenCalled();
					expect(
						replaceQrCodeWithCancelledMock,
					).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261213,
				numRuns: 15,
				examples: [
					['ABCD2345', 'original', true],
					['ABCD2345', 'original', undefined],
				],
			},
		);
	});
	it('treats an already-cancelled registration as a retry-safe success', async () => {
		adminMock.setDocSnapshot('registrations/user-4', {
			uid: 'user-4',
			qrcode: 'NEWCODE1',
			firstName: 'Customer',
			emailAddress: 'customer@example.com',
			previousDateTimeSlot: {
				id: 'slot-1',
				dateTime: '2025-12-10T18:00:00.000Z',
			},
			cancelledOn: new Date('2025-12-01T00:00:00.000Z'),
			cancellationLogId: 'cancel-log-1',
			qrCodeStoragePath: 'registrations/user-4/replacement.png',
		});

		adminMock.setDocSnapshot(receipt, {
			operation: 'undoRegistration',
			result: true,
		});
		adminMock.setDocSnapshot('cancellations/cancel-log-1', {
			uid: 'user-4',
			actorUid: 'user-4',
			cancelledOn: new Date('2025-12-01T00:00:00.000Z'),
			programYear: 2025,
			supersededConfirmationCode: 'ABCD2345',
			supersededQrCodeStoragePath: 'registrations/user-4/original.png',
			replacementConfirmationCode: 'NEWCODE1',
			replacementQrCodeStoragePath:
				'registrations/user-4/replacement.png',
		});

		await expect(cancel()).resolves.toBe(true);
		expect(adminMock.transactionSet).not.toHaveBeenCalled();
		expect(adminMock.transactionCreate).not.toHaveBeenCalled();
	});

	it('requires staff to cancel another account and rejects unavailable cancellations', async () => {
		const { undoRegistration } = handlers;
		await expect(
			undoRegistration(
				createCallableRequest(
					{ mutationId: 'cancel-user-0001', uid: 'customer-2' },
					{ uid: 'user-4' },
				),
			),
		).rejects.toMatchObject({ code: 'permission-denied' });

		adminMock.setDocSnapshot('registrations/user-4', {
			uid: 'user-4',
			registrationSubmittedOn: new Date(),
			qrcode: 'ABCD2345',
			qrCodeStoragePath: 'registrations/user-4/qr.png',
		});
		adminMock.setDocSnapshot('_testConfig/publicParameters', {
			admin: { allowCancelRegistration: false },
		});

		await expect(cancel()).rejects.toMatchObject({
			code: 'failed-precondition',
		});
	});

	it('blocks cancellation and rescheduling on missing, incomplete or checked-in tickets without writes', async () => {
		const { undoRegistration, changeRegistrationDateTime } = handlers;
		const uid = 'user-4';
		const mutationId = 'ticket-change-0001';
		const slotId = 'slot-new';
		adminMock.setDocSnapshot('_testConfig/publicParameters', {
			admin: {
				allowCancelRegistration: true,
				allowChangeRegistration: true,
			},
		});
		adminMock.setDocSnapshot('dateTimeSlots/' + slotId, {
			programYear: 2025,
			enabled: true,
			maxSlots: 10,
			dateTime: new Date(),
		});
		adminMock.setDocSnapshot(
			'registrations/' + uid + '/mutationReceipts/' + mutationId,
			{},
			false,
		);
		const ticket = fc
			.record({
				uid: fc.constant(uid),
				registrationSubmittedOn: fc.option(fc.constant(new Date()), {
					nil: undefined,
				}),
				hasCheckedIn: fc.boolean(),
				qrCodeStoragePath: fc.option(fc.constant('ticket.png'), {
					nil: undefined,
				}),
				qrcode: fc.option(fc.constant('12345678'), { nil: undefined }),
			})
			.filter(
				(t) =>
					!t.registrationSubmittedOn ||
					t.hasCheckedIn ||
					!t.qrCodeStoragePath,
			);
		await fc.assert(
			fc.asyncProperty(fc.option(ticket), async (state) => {
				adminMock
					.getDocRef('registrations/' + uid)
					.get.mockResolvedValue({
						exists: state !== null,
						data: () => state ?? undefined,
					});
				const error = {
					code: state ? 'failed-precondition' : 'not-found',
				};
				await expect(
					undoRegistration(
						createCallableRequest({ mutationId }, { uid }),
					),
				).rejects.toMatchObject(error);
				await expect(
					changeRegistrationDateTime(
						createCallableRequest({ mutationId, slotId }, { uid }),
					),
				).rejects.toMatchObject(error);
				expect(adminMock.transactionSet).not.toHaveBeenCalled();
				expect(adminMock.transactionCreate).not.toHaveBeenCalled();
				expect(adminMock.transactionUpdate).not.toHaveBeenCalled();
			}),
			{ seed: 20261213, numRuns: 45, examples: [[null]] },
		);
	});
	it('refuses a new equivalent cancellation when its immutable cancellation log is unavailable', async () => {
		adminMock.setDocSnapshot('registrations/user-4', {
			uid: 'user-4',
			cancelledOn: new Date(),
			cancellationLogId: 'missing-log',
			qrcode: 'ABCD2345',
			qrCodeStoragePath: 'registrations/user-4/qr.png',
		});
		await expect(cancel()).rejects.toMatchObject({ code: 'internal' });
	});

	it('replays an earlier cancellation after a new submission without reading current policy or changing it', async () => {
		adminMock.setDocSnapshot('registrations/user-4', {
			uid: 'user-4',
			registrationSubmittedOn: new Date(),
			dateTimeSlot: { id: 'new-slot' },
		});
		adminMock.setDocSnapshot(receipt, {
			operation: 'undoRegistration',
			result: true,
		});
		adminMock.setDocSnapshot('_testConfig/publicParameters', {
			admin: { allowCancelRegistration: false },
		});
		await expect(cancel()).resolves.toBe(true);
		expect(adminMock.transactionSet).not.toHaveBeenCalled();
		expect(adminMock.transactionCreate).not.toHaveBeenCalled();
		expect(adminMock.transactionDelete).not.toHaveBeenCalled();
	});
});
