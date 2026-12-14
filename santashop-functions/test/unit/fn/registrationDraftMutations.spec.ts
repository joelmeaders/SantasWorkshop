import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createAccountAdminMock,
	type AccountAdminMock,
	loadAccountRegistrationHandlers,
} from '../helpers/account-registration.unit-helper';
import { PROGRAM_YEAR } from '../../../src/utility/runtime-config';

describe('draft registration mutation handlers', () => {
	let adminMock: AccountAdminMock;

	const owner = { uid: 'user-draft' };
	const path = 'registrations/user-draft';
	const mutationId = 'child-mutation-001';
	const receiptPath = path + '/mutationReceipts/' + mutationId;
	const childInput = {
		id: 42,
		firstName: 'Noelle',
		lastName: 'Elf',
		dateOfBirth: '2020-12-15',
		toyType: 'girls' as const,
	};
	let handlers: Awaited<ReturnType<typeof loadAccountRegistrationHandlers>>;
	beforeEach(async () => {
		vi.spyOn(Date, 'now').mockReturnValue(
			Date.parse('2025-12-01T00:00:00.000Z'),
		);
		adminMock = createAccountAdminMock();
		handlers = await loadAccountRegistrationHandlers(adminMock);
		adminMock.setDocSnapshot(receiptPath, {}, false);
	});
	const remove = (
		childId = 42,
	): ReturnType<typeof handlers.deleteDraftChild> =>
		handlers.deleteDraftChild(
			createCallableRequest({ mutationId, childId }, owner),
		);

	const seedDraft = (children: unknown[] = []): void => {
		adminMock.setDocSnapshot('registrations/user-draft', {
			uid: 'user-draft',
			children,
		});
		adminMock.setDocSnapshot('_testConfig/publicParameters', {
			registrationEnabled: true,
			admin: { preRegistrationEnabled: true },
		});
	};

	it('stores a server-canonical child and a replay receipt', async () => {
		seedDraft();
		const child = {
			...childInput,
			firstName: '  Noelle ',
			lastName: ' Elf ',
			dateOfBirth: new Date(childInput.dateOfBirth),
		};
		await expect(
			handlers.saveDraftChild(
				createCallableRequest({ mutationId, child }, owner),
			),
		).resolves.toBe(true);

		expect(adminMock.transactionSet).toHaveBeenCalledWith(
			expect.objectContaining({ path: 'registrations/user-draft' }),
			expect.objectContaining({
				children: [
					expect.objectContaining({
						id: 42,
						firstName: 'Noelle',
						lastName: 'Elf',
						programYearAdded: 2025,
						enabled: true,
					}),
				],
			}),
			expect.anything(),
		);
		expect(adminMock.transactionCreate).toHaveBeenCalledTimes(1);
	});

	it('rejects children aged twelve or older before writing the draft', async () => {
		await fc.assert(
			fc.asyncProperty(fc.integer({ min: 12, max: 25 }), async (age) => {
				const child = {
					...childInput,
					dateOfBirth: new Date(PROGRAM_YEAR - age, 11, 31),
				};
				await expect(
					handlers.saveDraftChild(
						createCallableRequest({ mutationId, child }, owner),
					),
				).rejects.toMatchObject({ code: 'invalid-argument' });
				expect(adminMock.transactionSet).not.toHaveBeenCalled();
				expect(adminMock.transactionCreate).not.toHaveBeenCalled();
			}),
			{ seed: 20261213, numRuns: 10, examples: [[12]] },
		);
	});
	it('requires an existing eligible child before selecting an enabled slot', async () => {
		seedDraft();
		adminMock.setDocSnapshot('dateTimeSlots/slot-1', {
			id: 'slot-1',
			programYear: 2025,
			enabled: true,
			maxSlots: 10,
			dateTime: new Date('2025-12-10T18:00:00.000Z'),
		});
		const request = createCallableRequest(
			{ mutationId, slotId: 'slot-1' },
			owner,
		);
		await expect(
			handlers.setDraftAppointment(request),
		).rejects.toMatchObject({ code: 'failed-precondition' });
		expect(adminMock.transactionSet).not.toHaveBeenCalled();
	});

	it('deletes only the selected child, preserving all siblings in order', async () => {
		const ids = fc.uniqueArray(fc.integer({ min: 1, max: 1000 }), {
			minLength: 1,
			maxLength: 8,
		});
		await fc.assert(
			fc.asyncProperty(ids, fc.nat(7), async (values, position) => {
				const children = values.map((id) => ({
					...childInput,
					id,
					dateOfBirth: new Date(childInput.dateOfBirth),
				}));
				const index = position % values.length;
				const expected = children.filter((_, i) => i !== index);
				seedDraft(children);
				adminMock.transactionSet.mockClear();
				await expect(remove(values[index])).resolves.toBe(true);
				expect(
					adminMock.transactionSet,
				).toHaveBeenCalledExactlyOnceWith(
					expect.objectContaining({ path }),
					{ children: expected },
					expect.anything(),
				);
			}),
			{
				seed: 20261213,
				numRuns: 15,
				examples: [
					[[42], 0],
					[[1, 42, 3], 1],
				],
			},
		);
	});
	it.each(['saveDraftChild', 'deleteDraftChild'] as const)(
		'%s returns an existing receipt even after submission and closure',
		async (operation) => {
			adminMock.setDocSnapshot('registrations/user-draft', {
				registrationSubmittedOn: new Date(),
				children: [],
			});
			adminMock.setDocSnapshot('_testConfig/publicParameters', {
				registrationEnabled: false,
			});
			adminMock.setDocSnapshot(receiptPath, { operation, result: true });
			const result =
				operation === 'saveDraftChild'
					? handlers.saveDraftChild(
							createCallableRequest(
								{ mutationId, child: childInput },
								owner,
							),
						)
					: remove();
			await expect(result).resolves.toBe(true);
			expect(adminMock.transactionSet).not.toHaveBeenCalled();
			expect(adminMock.transactionCreate).not.toHaveBeenCalled();
		},
	);

	it('rejects a receipt belonging to another operation without writing', async () => {
		seedDraft();
		adminMock.setDocSnapshot(receiptPath, {
			operation: 'saveDraftChild',
			result: true,
		});
		await expect(remove()).rejects.toMatchObject({
			code: 'already-exists',
		});
		expect(adminMock.transactionSet).not.toHaveBeenCalled();
		expect(adminMock.transactionCreate).not.toHaveBeenCalled();
	});

	it('replaces a matching child without mutating the read snapshot on transaction retry', async () => {
		const children = [
			{ ...childInput, firstName: 'Old' },
			{ ...childInput, id: 43 },
		];
		seedDraft(children);
		const run = adminMock.runTransaction.getMockImplementation();
		if (!run) throw new Error('Transaction fixture is missing.');
		adminMock.runTransaction.mockImplementation(async (callback) => {
			await run(callback);
			await run(callback);
		});
		await handlers.saveDraftChild(
			createCallableRequest({ mutationId, child: childInput }, owner),
		);
		expect(children[0].firstName).toBe('Old');
		for (const [, update] of adminMock.transactionSet.mock.calls) {
			expect(update.children).toHaveLength(2);
			expect(update.children[0]).toMatchObject({
				id: 42,
				firstName: 'Noelle',
			});
			expect(update.children[1]).toEqual(children[1]);
		}
		expect(adminMock.transactionCreate).toHaveBeenCalledTimes(2);
		// The fake retries the callback; atomic persistence is verified by emulator tests.
	});

	it.each(['missing', 'submitted', 'closed', 'child-not-found'])(
		'rejects %s state without a receipt or child write',
		async (state) => {
			seedDraft();
			if (state === 'missing')
				adminMock
					.getDocRef('registrations/user-draft')
					.get.mockResolvedValue({
						exists: false,
						data: () => undefined,
					});
			if (state === 'submitted')
				adminMock.setDocSnapshot('registrations/user-draft', {
					registrationSubmittedOn: new Date(),
				});
			if (state === 'closed')
				adminMock.setDocSnapshot('_testConfig/publicParameters', {
					registrationEnabled: false,
				});
			await expect(remove()).rejects.toMatchObject({
				code:
					state === 'missing' || state === 'child-not-found'
						? 'not-found'
						: 'failed-precondition',
			});
			expect(adminMock.transactionSet).not.toHaveBeenCalled();
			expect(adminMock.transactionCreate).not.toHaveBeenCalled();
		},
	);

	it('rejects unauthenticated or foreign-record payloads before any transaction', async () => {
		const { deleteDraftChild } = handlers;
		const request = createCallableRequest({
			mutationId: 'child-mutation-001',
			childId: 42,
		});
		await expect(
			deleteDraftChild({ ...request, auth: undefined }),
		).rejects.toMatchObject({ code: 'unauthenticated' });
		await expect(
			deleteDraftChild({
				...request,
				data: { ...request.data, uid: 'someone-else' },
			} as typeof request),
		).rejects.toMatchObject({ code: 'invalid-argument' });
		expect(adminMock.runTransaction).not.toHaveBeenCalled();
	});
});
