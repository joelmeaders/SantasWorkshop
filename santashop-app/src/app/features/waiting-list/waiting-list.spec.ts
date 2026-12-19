import { type DateTimeSlot, type Registration, type WaitingListSource } from '@santashop/models';
import { signal } from '@angular/core';
import { deferred } from '../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import {
	AppStateService,
	AuthService,
	FunctionsWrapper,
} from '@santashop/core/customer';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WaitingList } from './waiting-list';

describe('Waiting-list membership', () => {
	const user = signal({ uid: 'shopper' });
	const settings = signal({ joiningEnabled: true });
	const read = vi.fn();
	const set = vi.fn();
	const calls = { getWaitingListState: read, setWaitingListMembership: set };
	const registration = signal<Registration | undefined>(undefined);
	const slots = signal<DateTimeSlot[] | undefined>(undefined);
	const dataError = signal(false);
	const source = signal<WaitingListSource>('overview');
	const retry = vi.fn();
	const membershipSettled = vi.fn();
	const draft = { qrCodeStoragePath: '' };
	let list: WaitingList;

	beforeEach(() => {
		vi.resetAllMocks();
		vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
		user.set({ uid: 'shopper' });
		settings.set({ joiningEnabled: true });
		TestBed.configureTestingModule({
			providers: [
				{ provide: AuthService, useValue: { session: user } },
				{
					provide: AppStateService,
					useValue: { waitingListSettings: settings },
				},
				{
					provide: FunctionsWrapper,
					useValue: {
						callableWrapper: (
							name: keyof typeof calls,
						): typeof read => calls[name],
					},
				},
			],
		});
		registration.set(undefined);
		slots.set(undefined);
		dataError.set(false);
		source.set('overview');
		list = TestBed.runInInjectionContext(() => new WaitingList({ registration, slots, dataError, source }, retry, membershipSettled));
	});

	afterEach(() => { vi.useRealTimers(); });

	it('offers the waiting list when the last appointment starts without requiring a new snapshot', () => {
		registration.set(draft);
		slots.set([{ programYear: 2026, enabled: true, maxSlots: 2, dateTime: new Date(Date.now() + 1000) }]);
		expect(list.state()?.reason).toBe('capacity-available');
		vi.advanceTimersByTime(1000);
		expect(list.state()).toEqual({ reason: 'eligible', active: false, canJoin: true });
		dataError.set(true);
		expect(list.state()).toBeUndefined();
		expect(list.error()).toBe(true);
	});

	it('replaces a pending remote read when the registration overview supplies its own availability', async () => {
		const old = deferred<{ data: { active: boolean } }>();
		read.mockReturnValueOnce(old.promise);
		source.set('weather');
		TestBed.tick();
		expect(list.pending()).toBe(true);
		source.set('overview');
		registration.set(draft);
		slots.set([]);
		TestBed.tick();
		expect(list.pending()).toBe(false);
		old.resolve({ data: { active: true } });
		await old.promise;
		expect(list.state()).toEqual({ reason: 'eligible', active: false, canJoin: true });
	});

	it('keeps the new shopper’s save pending when an earlier shopper’s request settles', async () => {
		const previous = deferred<void>();
		const current = deferred<void>();
		set.mockReturnValueOnce(previous.promise).mockReturnValueOnce(current.promise);
		registration.set(draft);
		slots.set([]);
		TestBed.tick();
		list.consent.set(true);
		const first = list.change(true);
		user.set({ uid: 'another' });
		TestBed.tick();
		expect(list.busy()).toBe(false);
		expect(list.consent()).toBe(false);
		list.consent.set(true);
		const second = list.change(true);
		previous.reject(new Error('Earlier request failed'));
		await first;
		expect(list.busy()).toBe(true);
		expect(list.error()).toBe(false);
		expect(list.saved()).toBe(false);
		current.resolve();
		await second;
		expect(list.state()?.active).toBe(true);
		expect(list.busy()).toBe(false);
	});

	it('only admits an unbooked shopper when joining is enabled and no usable slots remain', () => {
		const status = fc.constantFrom(
			'draft',
			'checked-in',
			'submitted',
			'booked',
			'joined',
		);
		const slot = fc.constantFrom('open', 'expired', 'full', 'disabled');
		fc.assert(
			fc.property(
				status,
				fc.boolean(),
				slot,
				(state, joiningEnabled, availability) => {
					settings.set({ joiningEnabled });
					registration.set({
						...draft,
						hasCheckedIn: state === 'checked-in',
						registrationSubmittedOn:
							state === 'submitted' ? new Date() : undefined,
						dateTimeSlot:
							state === 'booked' ? { id: 'booked' } : undefined,
						waitingList: { joinedOn: new Date(), membershipId: 'member', source: 'overview', active: state === 'joined' },
					});
					slots.set([
						{
							programYear: 2026, enabled: availability !== 'disabled',
							dateTime: new Date(
								Date.now() +
									(availability === 'expired' ? -1 : 1) *
										86400000,
							),
							slotsReserved: availability === 'full' ? 1 : 0,
							maxSlots: 1,
						},
					]);
					expect(list.state()?.active).toBe(state === 'joined');
					expect(list.state()?.canJoin).toBe(
						state === 'draft' &&
							joiningEnabled &&
							availability !== 'open',
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 40,
				examples: [
					['draft', true, 'expired'],
					['draft', true, 'full'],
					['draft', true, 'disabled'],
					['draft', true, 'open'],
					['joined', false, 'open'],
				],
			},
		);
		expect(read).not.toHaveBeenCalled();
	});

	it('keeps failed availability distinct from no openings and retries through the draft', async () => {
		expect(list.pending()).toBe(true);
		registration.set(draft);
		dataError.set(true);
		expect(list.pending()).toBe(false);
		expect(list.error()).toBe(true);
		list.reload();
		expect(retry).toHaveBeenCalledOnce();
		expect(read).not.toHaveBeenCalled();
	});

	it('requires consent, deduplicates retries and forgets a prior opt-in after booking', async () => {
		registration.set(draft);
		slots.set([]);
		TestBed.tick();
		await list.change(true);
		expect(list.visible()).toBe(true);
		expect(list.canChange()).toBe(false);
		await list.change(false);
		expect(set).not.toHaveBeenCalled();
		list.consent.set(true);
		expect(list.canChange()).toBe(true);
		set.mockRejectedValueOnce(new Error('response lost'));
		await Promise.all([list.change(true), list.change(true)]);
		expect(set).toHaveBeenCalledOnce();
		expect(membershipSettled).toHaveBeenCalledOnce();
		expect(list.error()).toBe(true);
		await list.change(true);
		const request = set.mock.calls[0][0];
		expect(request).toEqual({
			active: true,
			source: 'overview',
			mutationId: expect.any(String),
		});
		expect(set).toHaveBeenNthCalledWith(2, request);
		expect(membershipSettled).toHaveBeenCalledTimes(2);
		expect(list.state()?.active).toBe(true);
		expect(list.consent()).toBe(false);
		expect(list.canChange()).toBe(true);
		await list.change(true);
		expect(set).toHaveBeenCalledTimes(2);
		registration.set({ ...draft, dateTimeSlot: { id: 'new' } });
		TestBed.tick();
		registration.set(draft);
		expect(list.state()?.active).toBe(false);
	});

	it('ignores a previous shopper’s late response after an identity change', async () => {
		const late = deferred<{ data: { active: boolean } }>();
		read.mockReturnValueOnce(late.promise)
			.mockResolvedValueOnce({
				data: { active: true, canJoin: false, reason: 'joined' },
			})
			.mockResolvedValueOnce({
				data: { active: false, canJoin: true, reason: 'eligible' },
			});
		source.set('weather');
		TestBed.tick();
		expect(list.pending()).toBe(true);
		user.set({ uid: 'another' });
		TestBed.tick();
		await vi.waitFor(() => expect(list.pending()).toBe(false));
		late.resolve({ data: { active: false } });
		await late.promise;
		await Promise.resolve();
		expect(list.state()?.active).toBe(true);
		expect(list.pending()).toBe(false);
		await list.change(false);
		expect(list.state()?.active).toBe(false);
		expect(set).toHaveBeenCalledWith(
			expect.objectContaining({ active: false }),
		);
	});
});
