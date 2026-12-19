import { AlertController, LoadingController, ModalController } from '@santashop/core/ui';
import type { DateTimeSlot } from '@santashop/models';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { StaffPreRegistration } from './staff-pre-registration';
import {
	provideProgramYearMock,
	provideCallables,
} from '../../../../test-helpers';
import { FireRepoLite } from '@santashop/core/admin/firestore';
import { of } from 'rxjs';
import { deferred } from '../../../../../../test-helpers/vitest';
import { LookupService } from '../../../shared/services/lookup.service';

describe('StaffPreRegistration', () => {
	let registration: StaffPreRegistration;
	const readMany = vi.fn();
	const slot = (
		id: string,
		day: number,
		reserved?: number,
	): DateTimeSlot => ({
		programYear: 2026,
		id,
		dateTime: new Date(2026, 11, day),
		enabled: true,
		maxSlots: 3,
		slotsReserved: reserved,
	});
	const child = {
		id: 1,
		firstName: 'Ava',
		lastName: 'Family',
		dateOfBirth: new Date(2017, 2, 4),
		enabled: true,
	};
	const searchUsersByEmailAddress = vi.fn();
	const callable = vi.fn();

	const loading = {
		present: vi.fn().mockResolvedValue(undefined),
		dismiss: vi.fn().mockResolvedValue(undefined),
	};
	const createLoading = vi.fn().mockResolvedValue(loading);
	const modal = {
		present: vi.fn().mockResolvedValue(undefined),
		onDidDismiss: vi.fn().mockResolvedValue({ data: undefined }),
	};
	const createModal = vi.fn().mockResolvedValue(modal);
	const createAlert = vi.fn().mockResolvedValue({ present: vi.fn() });
	beforeEach(() => {
		vi.clearAllMocks();
		readMany.mockReturnValue(
			of([slot('late', 13), slot('full', 12, 3), slot('early', 12, 2)]),
		);
		searchUsersByEmailAddress.mockResolvedValue([]);
		callable.mockResolvedValue({ data: 1 });
		modal.onDidDismiss.mockResolvedValue({});
		TestBed.configureTestingModule({
			providers: [
				StaffPreRegistration,
				{
					provide: FireRepoLite,
					useValue: {
						collection: vi.fn().mockReturnValue({ readMany }),
					},
				},
				provideCallables({ callableAdminPreRegister: callable }),
				{
					provide: LookupService,
					useValue: { searchUsersByEmailAddress },
				},
				{ provide: ModalController, useValue: { create: createModal } },
				{ provide: AlertController, useValue: { create: createAlert } },
				{
					provide: LoadingController,
					useValue: { create: createLoading, getTop: async () => loading, dismiss: loading.dismiss },
				},
				provideProgramYearMock(2026),
			],
		});

		registration = TestBed.inject(StaffPreRegistration);
		TestBed.tick();
	});

	it('checks and registers one family once even when staff confirm twice during lookup', async () => {
		const result = deferred<never[]>();
		searchUsersByEmailAddress.mockReturnValue(result.promise);
		registration.form.patchValue({ emailAddress: 'family@example.test' });
		const first = registration.submit();
		const repeat = registration.submit();
		result.resolve([]);
		await Promise.all([first, repeat]);
		expect(searchUsersByEmailAddress).toHaveBeenCalledOnce();
		expect(callable).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ emailAddress: 'family@example.test' }));
	});

	it.each(['lookup', 'write'])('retains a new family after resetting during an earlier %s', async (stage) => {
		const lookup = deferred<never[]>();
		const write = deferred();
		if (stage === 'lookup') searchUsersByEmailAddress.mockReturnValueOnce(lookup.promise);
		else callable.mockReturnValueOnce(write.promise);
		registration.form.patchValue({ emailAddress: 'first@example.test' });
		const pending = registration.submit();
		if (stage === 'write') await vi.waitFor(() => expect(callable).toHaveBeenCalledOnce());
		registration.reset();
		registration.form.patchValue({ emailAddress: 'second@example.test' });
		registration.setChildren([child]);
		lookup.resolve([]);
		write.resolve();
		await pending;
		expect(callable).toHaveBeenCalledTimes(stage === 'lookup' ? 0 : 1);
		expect(registration.form.value.emailAddress).toBe('second@example.test');
		expect(registration.children()).toEqual([child]);
		expect(createAlert).not.toHaveBeenCalled();
	});

	it('keeps the draft open for correction and retry on a failed account lookup', async () => {
		searchUsersByEmailAddress.mockRejectedValueOnce(new Error('Lookup failed'));
		registration.form.patchValue({ emailAddress: 'family@example.test' });
		await registration.submit();
		expect(createAlert).toHaveBeenCalledWith(expect.objectContaining({ message: 'Lookup failed' }));
		expect(registration.form.enabled).toBe(true);
		expect(callable).not.toHaveBeenCalled();
		await registration.submit();
		expect(callable).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ emailAddress: 'family@example.test' }));
	});

	it('keeps the family but requires a fresh choice when the reviewed time has moved', async () => {
		const emailAddress = 'family@example.test';
		registration.form.patchValue({ emailAddress, dateTimeSlot: slot('early', 12) });
		registration.setChildren([child]);
		const moved = slot('early', 14);
		readMany.mockReturnValueOnce(of([moved]));
		callable.mockRejectedValueOnce({ details: { reason: 'appointment-review-required' } });
		await registration.submit();
		expect(registration.form.value).toMatchObject({ emailAddress, dateTimeSlot: null });
		expect(registration.children()).toEqual([child]);
		expect(createAlert).toHaveBeenCalledWith(expect.objectContaining({ message: 'Pick a date and time' }));
		TestBed.tick();
		const choice = { id: moved.id, dateTime: moved.dateTime };
		expect(registration.availableSlots()).toEqual([choice]);
		registration.form.patchValue({ dateTimeSlot: registration.availableSlots()?.[0] });
		readMany.mockReturnValueOnce(of([]));
		await registration.submit();
		expect(callable).toHaveBeenLastCalledWith(expect.objectContaining({ dateTimeSlot: choice }));
		TestBed.tick();
		expect(registration.availableSlots()).toEqual([]);
	});

	it('sorts available slots, excludes full slots and keeps stable identifiers', () => {
		expect(registration.availableSlots()).toMatchObject([
			{ id: 'early' },
			{ id: 'late' },
		]);
	});

	it('manages children and uses a selected referral from the modal', async () => {
		registration.setChildren([{ ...child, id: 2, firstName: 'Noah' }]);
		modal.onDidDismiss.mockResolvedValue({ data: 'School flyer' });

		await registration.chooseReferral();

		expect(registration.children()).toMatchObject([
			{ id: 2, firstName: 'Noah' },
		]);

		expect(registration.form.controls['referredBy'].value).toBe(
			'School flyer',
		);
		expect(registration.chosenReferrer()).toBe('School flyer');
	});

	it('preserves drafts on duplicate or failed registration and sends calendar birthdays in UTC', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 365 }),
				fc.emailAddress(),
				async (day, emailAddress) => {
					vi.clearAllMocks();
					registration.reset();
					registration.form.patchValue({
						firstName: 'Ada',
						emailAddress,
					});
					const local = new Date(2017, 0, day);
					registration.setChildren([{ ...child, dateOfBirth: local }]);
					searchUsersByEmailAddress.mockResolvedValueOnce([{ emailAddress }]);
					await registration.submit();
					expect(searchUsersByEmailAddress).toHaveBeenCalledWith(
						emailAddress,
					);
					expect(callable).not.toHaveBeenCalled();
					expect(createLoading).not.toHaveBeenCalled();
					expect(createAlert).toHaveBeenCalledWith(
						expect.objectContaining({
							subHeader: 'This customer already has an account.',
						}),
					);
					callable.mockRejectedValueOnce(
						new Error('Callable unavailable'),
					);
					await registration.submit();
					expect(createAlert).toHaveBeenLastCalledWith(
						expect.objectContaining({
							header: 'Error registering',
							message: 'Callable unavailable',
						}),
					);
					expect(loading.dismiss).toHaveBeenCalledOnce();
					expect(registration.children()).toMatchObject([
						{ dateOfBirth: local },
					]);
					expect(registration.form.value.emailAddress).toBe(
						emailAddress,
					);
					await registration.submit();
					expect(callable).toHaveBeenCalledTimes(2);
					expect(callable).toHaveBeenLastCalledWith(
						expect.objectContaining({
							emailAddress,
							children: [
								{
									...child,
									dateOfBirth: new Date(
										Date.UTC(2017, 0, day),
									),
								},
							],
						}),
					);
					expect(registration.children()).toEqual([]);
					expect(registration.form.value.emailAddress).toBeFalsy();
					expect(registration.chosenReferrer()).toBeNull();
					expect(createAlert).toHaveBeenLastCalledWith(
						expect.objectContaining({
							header: 'Registration Complete',
						}),
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 10,
				examples: [
					[1, 'first@example.test'],
					[365, 'last@example.test'],
				],
			},
		);
	});
});
