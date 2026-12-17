import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';
import {
	type ReviewClaims,
	REGISTRATION_REVIEW_READER,
	type RegistrationReviewReader,
	type ReviewCaseRegistration,
	type ReviewMutationResult,
} from './registration-review-reader';
import { ReviewActions } from './review-actions';

const record: ReviewCaseRegistration = {
	id: 'DEMO-R1',
	name: 'First Fixture',
	email: 'first@example.test',
	appointment: '',
	expectedRevision: '10:0',
	availableActions: [
		'contact',
		'editChild',
		'removeChild',
		'restoreChild',
		'cancel',
		'reinstate',
		'blacklist',
		'unblacklist',
	],
	children: [
		{
			childIndex: 0,
			name: 'Ari Fixture',
			firstName: 'Ari',
			lastName: 'Fixture',
			birthDate: '2018-06-01',
			enabled: true,
		},
		{
			childIndex: 0,
			name: 'Ren Fixture',
			removed: true,
			birthDate: '2017-06-01',
		},
		{ name: 'Unlinked Fixture', birthDate: '' },
	],
};

describe('ReviewActions', () => {
	const performAction =
		vi.fn<NonNullable<RegistrationReviewReader['performAction']>>();
	const caseId = signal('DEMO-CASE');
	const selection = signal(record);
	const claims = signal<ReviewClaims>({ owner: true });
	const updated = vi.fn();
	let review: ReviewActions;

	beforeEach(() => {
		performAction.mockReset();
		TestBed.configureTestingModule({
			providers: [{ provide: REGISTRATION_REVIEW_READER, useValue: { performAction } }],
		});
		caseId.set('DEMO-CASE');
		selection.set(record);
		claims.set({ owner: true });
		updated.mockClear();
		review = TestBed.runInInjectionContext(() => new ReviewActions(caseId, selection, claims, vi.fn(), updated));
	});

	it('only lists server-authorized and revision-bound options in escalation order', () => {
		expect(
			review.registrationSteps().map(({ action }) => action),
		).toEqual(['contact', 'cancel', 'blacklist']);
		expect(
			review.registrationRecovery().map(({ action }) => action),
		).toEqual(['reinstate', 'unblacklist']);
		expect(
			review
				.childActions()
				.map(({ child, options }) => [
					child.name,
					options.map(({ action }) => action),
				]),
		).toEqual([
			['Ari Fixture', ['editChild', 'removeChild']],
			['Ren Fixture', ['restoreChild']],
		]);
		selection.set({ ...record, email: '' });
		expect(
			review.steps().some(({ action }) => action === 'contact'),
		).toBe(false);
		selection.set({ ...record, expectedRevision: undefined });
		expect(review.steps()).toEqual([]);
		selection.set(record);
		claims.set({
			roles: ['admin', 'registration-review'],
		});
		expect(review.steps().map(({ action }) => action)).toEqual(
			expect.arrayContaining(['cancel', 'blacklist']),
		);
		expect(
			review.recovery().some(({ action }) => action === 'unblacklist'),
		).toBe(true);
		claims.set({ roles: ['admin'] });
		expect(review.steps()).toEqual([]);
		expect(review.recovery()).toEqual([]);
	});

	it('holds submission for a valid child edit, sends no email by default, and never submits twice in flight', () => {
		const response = new Subject<ReviewMutationResult>();
		performAction.mockReturnValue(response);
		const option = review
			.steps()
			.find(({ action }) => action === 'editChild');
		if (!option) throw new Error('Missing synthetic child option.');
		review.open(option);
		expect(review.notify()).toBe(false);
		expect(review.canConfirm()).toBe(false);
		review.reason.set('correct-child-information');
		review.notify.set(true);
		review.birthDate.set('malformed');
		review.confirm();
		expect(performAction).not.toHaveBeenCalled();
		review.birthDate.set('2018-02-29');
		review.confirm();
		expect(performAction).not.toHaveBeenCalled();
		review.birthDate.set('2018-08-22');
		review.firstName.set('  Ariella  ');
		review.confirm();
		review.confirm();
		review.close();
		expect(performAction).toHaveBeenCalledTimes(1);
		expect(performAction).toHaveBeenCalledWith({
			action: 'editChild',
			caseId: 'DEMO-CASE',
			registrationId: 'DEMO-R1',
			expectedRevision: '10:0',
			mutationId: expect.any(String),
			reason: 'correct-child-information',
			childIndex: 0,
			child: {
				firstName: 'Ariella',
				lastName: 'Fixture',
				birthDate: '2018-08-22',
			},
		});
		response.next({
			action: 'editChild',
			registrationId: 'DEMO-R1',
			notification: 'not-requested',
		});
		expect(review.prompt()).toBeNull();
		expect(updated).toHaveBeenCalledExactlyOnceWith('Action recorded. No shopper email was requested.');
	});

	it('does not carry an authorization across cases containing the same registration', () => {
		review.open(review.steps()[0]);
		review.reason.set('verify-registration');
		caseId.set('ANOTHER-CASE');
		review.confirm();
		expect(performAction).not.toHaveBeenCalled();
		expect(review.error()).toContain('reload the case');
	});

	it.each(['case', 'shopper', 'access'])('discards late action feedback after changing %s', (change) => {
		const response = new Subject<ReviewMutationResult>();
		performAction.mockReturnValue(response);
		review.open(review.steps()[0]);
		review.reason.set('verify-registration');
		review.confirm();
		expect(performAction).toHaveBeenCalledOnce();
		if (change === 'case') caseId.set('NEXT');
		if (change === 'shopper') selection.set({ ...record, id: 'NEXT' });
		if (change === 'access') claims.set({ roles: ['admin'] });
		response.next({ action: 'contact', registrationId: record.id, notification: 'queued' });
		expect(review.pending()).toBe(false);
		expect(review.prompt()).toBeNull();
		expect(updated).not.toHaveBeenCalled();
	});

	it('rejects a stale selection before sending and retains the mutation ID for an identical retry', () => {
		performAction
			.mockReturnValueOnce(
				throwError(() => new Error('Temporary synthetic failure')),
			)
			.mockReturnValueOnce(
				of({
					action: 'contact',
					registrationId: 'DEMO-R1',
					notification: 'queued',
				}),
			);
		const option = review.steps()[0];
		review.open(option);
		review.reason.set('verify-registration');
		review.message.set('  Selected shopper only  ');
		selection.set({
			...record,
			expectedRevision: '11:0',
		});
		review.confirm();
		expect(review.error()).toContain('Registration changed');
		expect(performAction).not.toHaveBeenCalled();
		selection.set(record);
		review.confirm();
		expect(review.error()).toContain('not confirmed');
		review.confirm();
		expect(performAction.mock.calls[0][0]).toEqual(
			performAction.mock.calls[1][0],
		);
		expect(performAction.mock.calls[1][0].notification).toEqual({
			recipient: 'first@example.test',
			customMessage: 'Selected shopper only',
		});
	});

	it('lets a reviewer distinguish unverified sign-in from a completed unblock', () => {
		claims.set({
			roles: ['admin', 'registration-review'],
		});
		const block = review
			.steps()
			.find(({ action }) => action === 'blacklist');
		const unblock = review
			.recovery()
			.find(({ action }) => action === 'unblacklist');
		if (!block || !unblock)
			throw new Error('Missing synthetic reviewer options.');
		performAction
			.mockReturnValueOnce(
				throwError(() => ({
					details: {
						reviewActionState: 'block-active-auth-unverified',
					},
				})),
			)
			.mockReturnValueOnce(
				of({
					action: 'unblacklist',
					registrationId: record.id,
					notification: 'not-requested',
					authAccess: 'requires-manual-review',
				}),
			);
		review.open(block);
		review.reason.set('both-parents-registered-same-children');
		review.confirm();
		expect(review.error()).toContain(
			'block is active, but sign-in restriction could not be verified',
		);
		review.close();
		review.open(unblock);
		review.reason.set('reviewed-and-cleared');
		review.confirm();
		expect(updated).toHaveBeenCalledWith(
			'Email block removed. Verify sign-in separately.',
		);
	});
});
