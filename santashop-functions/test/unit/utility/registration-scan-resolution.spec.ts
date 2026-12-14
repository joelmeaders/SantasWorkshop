import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';

describe('registration scan resolution', () => {
	let adminMock: ReturnType<typeof createBackgroundAdminMock>;

	beforeEach(() => {
		adminMock = createBackgroundAdminMock();
	});

	const loadResolver = async () => {
		vi.resetModules();
		vi.doMock('firebase-admin', () => adminMock.module);
		return import('../../../src/utility/registration-scan');
	};

	const submittedRegistration = (uid = 'customer-1') => ({
		uid,
		qrcode: 'ABCD1234',
		registrationSubmittedOn: new Date('2025-12-01T00:00:00.000Z'),
		firstName: 'Buddy',
		lastName: 'Elf',
		emailAddress: 'buddy@example.com',
	});

	const method = fc.constantFrom('camera' as const, 'manual' as const);
	it('only admits enabled shoppers with submitted tickets and never records a duplicate on first scan', async () => {
		const { resolveRegistrationCode: scan } = await loadResolver();
		const state = fc.constantFrom('disabled', 'eligible', 'incomplete');
		await fc.assert(
			fc.asyncProperty(
				method,
				state,
				fc.uuid(),
				async (input, expected, id) => {
					const data =
						expected === 'incomplete'
							? { uid: id, qrcode: 'ABCD1234' }
							: submittedRegistration(id);
					adminMock.setCollectionDocs('registrations', [
						{ id, data },
					]);
					adminMock.setDocSnapshot('shopperAccess/' + id, {
						disabled: expected === 'disabled',
					});
					const result = scan('ABCD1234', input, 'staff-1');
					if (expected === 'disabled') {
						await expect(result).rejects.toMatchObject({
							code: 'failed-precondition',
							message: expect.stringContaining(
								'There is an issue with this account.',
							),
						});
					} else if (expected === 'eligible') {
						await expect(result).resolves.toMatchObject({
							disposition: expected,
							registration: { uid: id },
						});
					} else {
						await expect(result).resolves.toEqual({
							disposition: expected,
							customerId: id,
						});
					}
					expect(
						adminMock.getCollectionRef('registrationScanAttempts')
							.doc,
					).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261213,
				numRuns: 20,
				examples: [
					['manual', 'disabled', 'customer-1'],
					['camera', 'disabled', 'customer-1'],
					['camera', 'eligible', 'customer-1'],
					['manual', 'incomplete', 'customer-1'],
				],
			},
		);
	});
	it('records a create conflict only when the check-in now exists', async () => {
		const { recordCheckInCreateConflictAttempt } = await loadResolver();
		const checkedInOn = new Date('2025-12-10T18:00:00.000Z');
		adminMock.setCollectionDocs('registrations', [
			{ id: 'customer-1', data: submittedRegistration() },
		]);
		adminMock.setDocSnapshot(
			'registrations/customer-1',
			submittedRegistration(),
		);

		await expect(
			recordCheckInCreateConflictAttempt(
				'customer-1',
				'staff-1',
				'camera',
				new Date('2025-12-10T18:04:00.000Z'),
			),
		).resolves.toBeUndefined();

		adminMock.setDocSnapshot('checkins/customer-1', {
			checkInDateTime: { toDate: () => checkedInOn },
		});
		await expect(
			recordCheckInCreateConflictAttempt(
				'customer-1',
				'staff-1',
				'camera',
				new Date('2025-12-10T18:04:00.000Z'),
			),
		).resolves.toMatchObject({
			disposition: 'duplicate-accidental',
			attempt: { outcome: 'duplicate-accidental' },
		});
	});

	it('records one rescan and increments risk only after five minutes', async () => {
		const { resolveRegistrationCode: scan } = await loadResolver();
		const checkedInOn = new Date('2025-12-10T18:00:00Z');
		adminMock.setCollectionDocs('registrations', [
			{ id: 'customer-1', data: submittedRegistration() },
		]);
		adminMock.setDocSnapshot('checkins/customer-1', {
			checkInDateTime: { toDate: () => checkedInOn },
		});
		const summary = 'registrationScanRiskSummaries/2025_customer-1';
		const attempts = adminMock.getCollectionRef(
			'registrationScanAttempts',
		).doc;
		await fc.assert(
			fc.asyncProperty(
				method,
				fc.integer({ min: 0, max: 600000 }),
				fc.nat(100),
				async (input, ms, prior) => {
					attempts.mockClear();
					adminMock.runTransaction.mockClear();
					adminMock.transactionSet.mockClear();
					adminMock.setDocSnapshot(summary, {
						accidentalAttemptCount: 2,
						lateDuplicateAttemptCount: prior,
						cancelledCodeAttemptCount: 1,
						totalRiskAttemptCount: prior + 1,
						firstRiskOn: { toDate: () => checkedInOn },
					});
					const outcome =
						ms <= 300000
							? 'duplicate-accidental'
							: 'duplicate-risk';
					const now = new Date(checkedInOn.getTime() + ms);
					await expect(
						scan('ABCD1234', input, 'staff-1', now),
					).resolves.toMatchObject({
						disposition: outcome,
						attempt: {
							outcome,
							elapsedSeconds: Math.floor(ms / 1000),
							codeSuffix: '1234',
						},
					});
					expect(attempts).toHaveBeenCalledOnce();
					if (ms <= 300000)
						expect(adminMock.transactionSet).not.toHaveBeenCalled();
					else {
						expect(adminMock.runTransaction).toHaveBeenCalledOnce();
						expect(adminMock.transactionSet).toHaveBeenCalledWith(
							adminMock.getDocRef(summary),
							expect.objectContaining({
								lateDuplicateAttemptCount: prior + 1,
								totalRiskAttemptCount: prior + 2,
								latestOutcome: outcome,
							}),
						);
					}
				},
			),
			{
				seed: 20261213,
				numRuns: 25,
				examples: [
					['camera', 240000, 0],
					['manual', 360000, 3],
					['manual', 300000, 1],
					['camera', 300001, 1],
				],
			},
		);
	});
	it('finds a cancelled superseded code and records it as a risk attempt', async () => {
		const { resolveRegistrationCode } = await loadResolver();
		adminMock.setCollectionDocs('registrations', []);
		adminMock.setCollectionDocs('cancellations', [
			{
				id: 'cancel-1',
				data: {
					uid: 'customer-1',
					programYear: 2025,
					supersededConfirmationCode: 'ABCD1234',
					cancelledOn: {
						toDate: () => new Date('2025-12-09T18:00:00.000Z'),
					},
				},
			},
		]);
		adminMock.setDocSnapshot(
			'registrations/customer-1',
			submittedRegistration(),
		);
		adminMock.setDocSnapshot('checkins/customer-1', {
			checkInDateTime: {
				toDate: () => new Date('2025-12-08T18:00:00.000Z'),
			},
		});

		await expect(
			resolveRegistrationCode('ABCD1234', 'camera', 'staff-1'),
		).resolves.toMatchObject({
			disposition: 'cancelled',
			cancellation: { id: 'cancel-1' },
			priorCheckIn: { checkInDateTime: expect.any(Object) },
			attempt: { outcome: 'cancelled' },
		});
	});

	it.each([true, false])('blocks a current cancelled ticket (audit log available = %s)', async (logged) => {
		const { resolveRegistrationCode: scan } = await loadResolver();
		const cancelledOn = new Date('2025-12-10T18:00:00Z');
		const now = new Date('2025-12-10T18:02:00Z');
		adminMock.setCollectionDocs('registrations', [{
			id: 'customer-1',
			data: { qrcode: 'ABCD1234', cancelledOn, cancellationLogId: 'log-1' },
		}]);
		const cancellation = { uid: 'customer-1', cancelledOn, source: 'registration-review' };
		if (logged) adminMock.setDocSnapshot('cancellations/log-1', cancellation);
		const result = await scan('ABCD1234', 'manual', 'staff', now);
		expect(result).toMatchObject({
			disposition: 'cancelled',
			registration: { uid: 'customer-1' },
			attempt: {
				customerId: 'customer-1', scannerUid: 'staff', inputMethod: 'manual',
				elapsedSeconds: 120, priorEventOn: cancelledOn, codeSuffix: '1234',
			},
		});
		if (logged) expect(result).toHaveProperty('cancellation', cancellation);
		else expect(result).not.toHaveProperty('cancellation');
		expect(result).not.toHaveProperty('priorCheckIn');
		expect(adminMock.transactionSet).toHaveBeenCalledWith(
			adminMock.getDocRef('registrationScanRiskSummaries/2025_customer-1'),
			expect.objectContaining({ cancelledCodeAttemptCount: 1, lateDuplicateAttemptCount: 0, totalRiskAttemptCount: 1 }),
		);
		if (result.disposition !== 'cancelled') throw new Error('Expected a cancelled ticket');
		const saved = adminMock.getDocRef('registrationScanAttempts/' + result.attempt.id).create;
		expect(saved).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
			codeFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/), codeSuffix: '1234', outcome: 'cancelled',
		}));
		expect(JSON.stringify(saved.mock.calls)).not.toContain('ABCD1234');
	});

	it('does not count a superseded ticket from an earlier program year against this season', async () => {
		const { resolveRegistrationCode: scan } = await loadResolver();
		adminMock.setCollectionDocs('registrations', []);
		adminMock.setCollectionDocs('cancellations', [{
			id: 'old', data: { uid: 'customer-1', programYear: 2024, supersededConfirmationCode: 'ABCD1234' },
		}]);
		await expect(scan('ABCD1234', 'camera', 'staff')).resolves.toEqual({ disposition: 'not-found' });
		expect(adminMock.getCollectionRef('registrationScanAttempts').doc).not.toHaveBeenCalled();
	});

	it('rejects ambiguous registration and cancellation code matches', async () => {
		const { resolveRegistrationCode } = await loadResolver();
		adminMock.setCollectionDocs('registrations', [
			{ id: 'one', data: submittedRegistration('one') },
			{ id: 'two', data: submittedRegistration('two') },
		]);
		await expect(
			resolveRegistrationCode('ABCD1234', 'camera', 'staff-1'),
		).rejects.toMatchObject({ code: 'failed-precondition' });

		adminMock.setCollectionDocs('registrations', []);
		adminMock.setCollectionDocs('cancellations', [
			{ id: 'one', data: {} },
			{ id: 'two', data: {} },
		]);
		await expect(
			resolveRegistrationCode('ABCD1234', 'camera', 'staff-1'),
		).rejects.toMatchObject({ code: 'failed-precondition' });
	});
});
