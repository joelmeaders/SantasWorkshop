import type { DateTimeSlot } from '@santashop/models';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PreRegistrationPage } from './pre-registration.page';
import {
	provideProgramYearMock,
	provideCallables,
} from '../../../../test-helpers';
import {
	AlertController,
	LoadingController,
	ModalController,
} from '@ionic/angular/standalone';
import { FireRepoLite } from '@santashop/core/admin/firestore';
import { of, Subject, throwError } from 'rxjs';
import { deferred } from '../../../../../../test-helpers/vitest';
import { LookupService } from '../../../shared/services/lookup.service';

describe('PreRegistrationPage', () => {
	let component: PreRegistrationPage;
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
		searchUsersByEmailAddress.mockReturnValue(of([]));
		callable.mockResolvedValue({ data: 1 });
		modal.onDidDismiss.mockResolvedValue({});
		TestBed.configureTestingModule({
			providers: [
				PreRegistrationPage,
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

		component = TestBed.inject(PreRegistrationPage);
	});

	it('checks and registers one family once even when staff confirm twice during lookup', async () => {
		const result = new Subject<never[]>();
		searchUsersByEmailAddress.mockReturnValue(result);
		component.form.patchValue({ emailAddress: 'family@example.test' });
		const first = component.register();
		const repeat = component.register();
		result.next([]);
		await Promise.all([first, repeat]);
		expect(searchUsersByEmailAddress).toHaveBeenCalledOnce();
		expect(callable).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ emailAddress: 'family@example.test' }));
	});

	it.each(['lookup', 'write'])('retains a new family after leaving during an earlier %s', async (stage) => {
		const lookup = new Subject<never[]>();
		const write = deferred();
		if (stage === 'lookup') searchUsersByEmailAddress.mockReturnValueOnce(lookup);
		else callable.mockReturnValueOnce(write.promise);
		component.form.patchValue({ emailAddress: 'first@example.test' });
		const pending = component.register();
		if (stage === 'write') await vi.waitFor(() => expect(callable).toHaveBeenCalledOnce());
		component.ionViewWillLeave();
		component.form.patchValue({ emailAddress: 'second@example.test' });
		await component.addChild(child);
		lookup.next([]);
		write.resolve();
		await pending;
		expect(callable).toHaveBeenCalledTimes(stage === 'lookup' ? 0 : 1);
		expect(component.form.value.emailAddress).toBe('second@example.test');
		expect(component.children()).toEqual([child]);
		expect(createAlert).not.toHaveBeenCalled();
	});

	it('keeps the draft open for correction and retry on a failed account lookup', async () => {
		searchUsersByEmailAddress.mockReturnValueOnce(throwError(() => new Error('Lookup failed')));
		component.form.patchValue({ emailAddress: 'family@example.test' });
		await component.register();
		expect(createAlert).toHaveBeenCalledWith(expect.objectContaining({ message: 'Lookup failed' }));
		expect(component.form.enabled).toBe(true);
		expect(callable).not.toHaveBeenCalled();
		await component.register();
		expect(callable).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ emailAddress: 'family@example.test' }));
	});

	it('keeps the family but requires a fresh choice when the reviewed time has moved', async () => {
		const emailAddress = 'family@example.test';
		component.form.patchValue({ emailAddress, dateTimeSlot: slot('early', 12) });
		await component.addChild(child);
		callable.mockRejectedValueOnce({ details: { reason: 'appointment-review-required' } });
		await component.register();
		expect(component.form.value).toMatchObject({ emailAddress, dateTimeSlot: null });
		expect(component.children()).toEqual([child]);
		expect(createAlert).toHaveBeenCalledWith(expect.objectContaining({ message: 'Pick a date and time' }));
		const choice = slot('early', 14);
		component.form.patchValue({ dateTimeSlot: choice });
		await component.register();
		expect(callable).toHaveBeenLastCalledWith(expect.objectContaining({ dateTimeSlot: choice }));
	});

	it('sorts available slots, excludes full slots and keeps stable identifiers', () => {
		expect(component.availableSlots()).toMatchObject([
			{ id: 'early' },
			{ id: 'late' },
		]);
		const early = slot('early', 12);
		expect(component.slotIndex(0, early)).toBe('early');
		expect(component.slotIndex(0, { ...early, id: undefined })).toBe('');
	});

	it('manages children and uses a selected referral from the modal', async () => {
		await component.addChild(child);
		await component.editChild({ ...child, firstName: 'Ada' });
		await component.addChild({ ...child, id: 2, firstName: 'Noah' });
		await component.removeChild(1);
		modal.onDidDismiss.mockResolvedValue({ data: 'School flyer' });

		await component.chooseReferral();

		expect(component.children()).toMatchObject([
			{ id: 2, firstName: 'Noah' },
		]);

		expect(component.form.controls['referredBy'].value).toBe(
			'School flyer',
		);
		expect(component.chosenReferrer()).toBe('School flyer');
	});

	it('preserves drafts on duplicate or failed registration and sends calendar birthdays in UTC', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 365 }),
				fc.emailAddress(),
				async (day, emailAddress) => {
					vi.clearAllMocks();
					component.ionViewWillLeave();
					component.form.patchValue({
						firstName: 'Ada',
						emailAddress,
					});
					const local = new Date(2017, 0, day);
					await component.addChild({ ...child, dateOfBirth: local });
					searchUsersByEmailAddress.mockReturnValueOnce(
						of([{ emailAddress }]),
					);
					await component.register();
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
					await component.register();
					expect(createAlert).toHaveBeenLastCalledWith(
						expect.objectContaining({
							header: 'Error registering',
							message: 'Callable unavailable',
						}),
					);
					expect(loading.dismiss).toHaveBeenCalledOnce();
					expect(component.children()).toMatchObject([
						{ dateOfBirth: local },
					]);
					expect(component.form.value.emailAddress).toBe(
						emailAddress,
					);
					await component.register();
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
					expect(component.children()).toEqual([]);
					expect(component.form.value.emailAddress).toBeFalsy();
					expect(component.chosenReferrer()).toBeNull();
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
