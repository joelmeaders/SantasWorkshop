import {
	createComponentWithoutTemplate,
	type ComponentInputs,
	deferred,
} from '../../../../../test-helpers/vitest';
import { TestBed } from '@angular/core/testing';
import {
	AppStateService,
	AuthService,
	FunctionsWrapper,
} from '@santashop/core/customer';
import * as fc from 'fast-check';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WaitingListComponent } from './waiting-list.component';

describe('Waiting-list membership', () => {
	const user = new BehaviorSubject({ uid: 'shopper' });
	const settings = new BehaviorSubject({ joiningEnabled: true });
	const read = vi.fn();
	const set = vi.fn();
	const calls = { getWaitingListState: read, setWaitingListMembership: set };
	let fixture: ComponentInputs<WaitingListComponent>;
	let list: WaitingListComponent;

	beforeEach(() => {
		vi.resetAllMocks();
		vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
		user.next({ uid: 'shopper' });
		settings.next({ joiningEnabled: true });
		TestBed.configureTestingModule({
			providers: [
				{ provide: AuthService, useValue: { currentUser$: user } },
				{
					provide: AppStateService,
					useValue: { waitingListSettings$: settings },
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
		fixture = createComponentWithoutTemplate(WaitingListComponent);
		list = fixture.instance;
		fixture.setInput('useLoadedData', true);
	});

	afterEach(() => { vi.useRealTimers(); });

	it('offers the waiting list when the last appointment starts without requiring a new snapshot', () => {
		fixture.setInput('registration', {});
		fixture.setInput('slots', [{ enabled: true, maxSlots: 2, dateTime: new Date(Date.now() + 1000) }]);
		expect(list.state()?.reason).toBe('capacity-available');
		vi.advanceTimersByTime(1000);
		expect(list.state()).toEqual({ reason: 'eligible', active: false, canJoin: true });
		fixture.setInput('dataError', true);
		expect(list.state()).toBeUndefined();
		expect(list.showDataError()).toBe(true);
	});

	it('replaces a pending remote read when the registration overview supplies its own availability', async () => {
		const old = deferred<{ data: { active: boolean } }>();
		read.mockReturnValueOnce(old.promise);
		fixture.setInput('useLoadedData', false);
		TestBed.tick();
		expect(list.pending()).toBe(true);
		fixture.setInput('useLoadedData', true);
		fixture.setInput('registration', {});
		fixture.setInput('slots', []);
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
		fixture.setInput('registration', {});
		fixture.setInput('slots', []);
		TestBed.tick();
		list.consent.set(true);
		const first = list.change(true);
		user.next({ uid: 'another' });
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
					settings.next({ joiningEnabled });
					fixture.setInput('registration', {
						hasCheckedIn: state === 'checked-in',
						registrationSubmittedOn:
							state === 'submitted' ? new Date() : null,
						dateTimeSlot:
							state === 'booked' ? { id: 'booked' } : null,
						waitingList: { active: state === 'joined' },
					});
					fixture.setInput('slots', [
						{
							enabled: availability !== 'disabled',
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
		const retry = vi.fn();
		list.retry.subscribe(retry);
		expect(list.pending()).toBe(true);
		fixture.setInput('registration', {});
		fixture.setInput('dataError', true);
		expect(list.pending()).toBe(false);
		expect(list.showDataError()).toBe(true);
		await list.reload();
		expect(retry).toHaveBeenCalledOnce();
		expect(read).not.toHaveBeenCalled();
	});

	it('requires consent, deduplicates retries and forgets a prior opt-in after booking', async () => {
		fixture.setInput('registration', {});
		fixture.setInput('slots', []);
		TestBed.tick();
		await list.change(true);
		expect(set).not.toHaveBeenCalled();
		list.consent.set(true);
		set.mockRejectedValueOnce(new Error('response lost'));
		await Promise.all([list.change(true), list.change(true)]);
		expect(set).toHaveBeenCalledOnce();
		expect(list.error()).toBe(true);
		await list.change(true);
		const request = set.mock.calls[0][0];
		expect(request).toEqual({
			active: true,
			source: 'overview',
			mutationId: expect.any(String),
		});
		expect(set).toHaveBeenNthCalledWith(2, request);
		expect(list.state()?.active).toBe(true);
		expect(list.consent()).toBe(false);
		fixture.setInput('registration', { dateTimeSlot: { id: 'new' } });
		TestBed.tick();
		fixture.setInput('registration', {});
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
		fixture.setInput('useLoadedData', false);
		TestBed.tick();
		expect(list.pending()).toBe(true);
		user.next({ uid: 'another' });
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
