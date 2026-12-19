import { signal } from '@angular/core';
import { AppointmentSlots, FireRepoLite, PROGRAM_YEAR } from '@santashop/core';
import { ModalController } from '@santashop/core/ui';
import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';

import type { DateTimeSlot } from '@santashop/models';
import { BehaviorSubject, Subject, defer, of, throwError } from 'rxjs';
import { PreRegistrationService } from '../../core/services/pre-registration.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModalControllerMock } from '../../../test-helpers';
import { AppointmentChange } from './confirmation/change-datetime-modal/appointment-change';
import { DraftSchedule } from './appointment-availability';

const now = Date.parse('2026-11-01T00:00:00Z');
const slot = (
	id: string,
	time: number,
	enabled = true,
	maxSlots = 3,
	slotsReserved?: number,
): DateTimeSlot => ({
	id,
	programYear: 2026,
	dateTime: new Date(time),
	enabled,
	maxSlots,
	slotsReserved,
});
const current = slot('current', Date.UTC(2026, 11, 20, 17));
const available = slot('available', Date.UTC(2026, 11, 20, 18));

describe('appointment availability before and after booking', () => {
	let schedule: DraftSchedule;
	let change: AppointmentChange;
	const draft = {
		slots: signal<DateTimeSlot[] | null | undefined>(undefined),
		busy: signal(false), canChooseDateTime: signal(true), expanded: signal(false),
	};
	const modalController = createModalControllerMock();
	const selected = vi.fn();
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
		vi.setSystemTime(now);
		selected.mockClear();
		modalController.dismiss.mockClear();
		TestBed.configureTestingModule({
			providers: [
				{ provide: ModalController, useValue: modalController },
				{ provide: PreRegistrationService, useValue: { hasCheckedIn$: of(false) } },
				{ provide: AppointmentSlots, useValue: { watch: (): typeof draft.slots => draft.slots } },
			],
		});
		draft.slots.set(undefined);
		draft.expanded.set(false);
		draft.busy.set(false);
		draft.canChooseDateTime.set(true);
		schedule = TestBed.runInInjectionContext(() => new DraftSchedule(draft, selected));
		change = TestBed.runInInjectionContext(() => new AppointmentChange(signal(current)));
		TestBed.tick();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('offers the same future, enabled, non-full appointments in both pickers', async () => {
		const input = fc.tuple(
			fc.oneof(
				fc.constantFrom(-1, 0, 1),
				fc.integer({ min: -86400000, max: 172800000 }),
			),
			fc.boolean(),
			fc.integer({ min: 1, max: 20 }),
			fc.option(fc.nat(25), { nil: undefined }),
		);
		const check = fc.asyncProperty(
			fc.array(input, { maxLength: 12 }),
			async (entries) => {
				selected.mockClear();
				modalController.dismiss.mockClear();
				const values = entries.map(([offset, ...rest], i) =>
					slot(String(i), now + offset, ...rest),
				);
				const ids = entries.flatMap(
					([offset, enabled, max, reserved], i) =>
						offset > 0 && enabled && (reserved ?? 0) < max
							? [String(i)]
							: [],
				);
				draft.slots.set(values);
				for (const list of [
					schedule.availableSlots(),
					change.filteredSlots(),
				])
					expect(list.map((s) => s.id)).toEqual(ids);
				expect(change.hasAlternatives()).toBe(ids.length > 0);
				for (const value of values) {
					if (!ids.includes(String(value.id))) {
						schedule.select(value);
						await change.selectSlot(value);
					}
				}
				expect(selected).not.toHaveBeenCalled();
				expect(modalController.dismiss).not.toHaveBeenCalled();
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 30,
			examples: [
				[
					[
						[-1, true, 10, 0],
						[0, true, 10, 0],
						[1, true, 10, 0],
						[1, false, 10, 0],
						[1, true, 10, 10],
					],
				],
			],
		});
	});
	it('groups both pickers by Denver day across UTC midnight', () => {
		const hours = fc.uniqueArray(fc.integer({ min: 8, max: 20 }), {
			minLength: 1,
			maxLength: 6,
		});
		const check = fc.property(hours, fc.boolean(), (input, nextDay) => {
			const sorted = [...input].sort((a, b) => a - b);
			const groups = nextDay ? [sorted, [10]] : [sorted];
			const values = groups.flatMap((list, day) =>
				list.map((h) =>
					slot(day + '-' + h, Date.UTC(2026, 11, 12 + day, h + 7)),
				),
			);
			draft.slots.set(values);
			const dates = groups.map((_, i) => '2026-12-' + (12 + i));
			const denver = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Denver' });
			const expected = groups.map((list, i) => list.map((h) => i + '-' + h));
			for (const days of [schedule.availableSlotDays(), change.availableDays()]) {
				expect(days.map((d) => d.dateKey)).toEqual(dates);
				expect(days.map((d) => denver.format(d.dateTime))).toEqual(dates);
				expect(days.map((d) => d.slots.map((s) => s.id))).toEqual(expected);
			}
		});
		fc.assert(check, {
			seed: 20261213,
			numRuns: 16,
			examples: [
				[[10, 14], true],
				[[16, 17], false],
				[[9, 18], false],
			],
		});
	});
	it('removes a slot when its start time arrives while the picker is open', () => {
		const start = now + 1000;
		schedule.open();
		draft.slots.set([slot('expiring', start)]);
		expect(schedule.availableSlots()).toHaveLength(1);
		vi.advanceTimersByTime(1000);
		expect(schedule.availableSlots()).toEqual([]);
		expect(change.filteredSlots()).toEqual([]);
	});
	it('excludes the current appointment when deciding whether an alternative exists', () => {
		draft.slots.set([
			current,
			{ ...available, slotsReserved: 3 },
			slot('disabled', now + 1000, false),
		]);
		expect(change.hasAlternatives()).toBe(false);
		draft.slots.set([current, available]);
		expect(change.hasAlternatives()).toBe(true);
		draft.slots.set([]);
		expect(change.hasAlternatives()).toBe(false);
		expect(modalController.dismiss).not.toHaveBeenCalled();
	});
	it('distinguishes loading and failure from no availability', () => {
		expect(change.loading()).toBe(true);
		expect(change.loadFailed()).toBe(false);
		expect(schedule.slotsLoading()).toBe(true);
		draft.slots.set(null);
		expect(change.loading()).toBe(false);
		expect(change.loadFailed()).toBe(true);
		draft.slots.set([]);
		expect(schedule.slotsLoading()).toBe(false);
		expect(schedule.availableSlots()).toEqual([]);
	});
	it('rechecks a stale click against the latest offers and the booked appointment', async () => {
		draft.slots.set([current, available]);
		await change.selectSlot(current);
		for (const latest of [
			[],
			[{ ...available, slotsReserved: available.maxSlots }],
			[{ ...available, dateTime: new Date(available.dateTime.valueOf() + 60_000) }],
		]) {
			draft.slots.set(latest);
			schedule.select(available);
			await change.selectSlot(available);
		}
		expect(selected).not.toHaveBeenCalled();
		expect(modalController.dismiss).not.toHaveBeenCalled();
		draft.slots.set([available]);
		draft.busy.set(true);
		schedule.select(available);
		draft.busy.set(false);
		draft.canChooseDateTime.set(false);
		schedule.select(available);
		expect(selected).not.toHaveBeenCalled();
	});
	it('distinguishes cancellation from an explicit change', async () => {
		schedule.open();
		draft.slots.set([available]);
		expect(draft.expanded()).toBe(true);
		draft.expanded.set(false);
		expect(selected).not.toHaveBeenCalled();
		schedule.open();
		schedule.select(available);
		expect(selected).toHaveBeenCalledExactlyOnceWith(available);
		expect(draft.expanded()).toBe(false);
		await change.selectSlot({ ...available, enabled: false });
		expect(modalController.dismiss).not.toHaveBeenCalled();
		expect(change.isCurrentSlot(current)).toBe(true);
		expect(change.isCurrentSlot(available)).toBe(false);
		await change.cancel();
		await change.selectSlot(available);
		expect(modalController.dismiss.mock.calls).toEqual([
			[null, 'cancel'],
			[available, 'confirm'],
		]);
	});
});

describe('Change Appointment refresh', () => {
	const checkedIn = new BehaviorSubject(false);
	const read = vi.fn();
	const open = (): AppointmentChange => TestBed.runInInjectionContext(() => new AppointmentChange(signal(current)));

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(now);
		checkedIn.next(false);
		read.mockReset().mockReturnValue(of([]));
		const readMany = vi.fn().mockReturnValue(defer(() => read()));
		TestBed.configureTestingModule({
			providers: [
				AppointmentSlots,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{ provide: FireRepoLite, useValue: { collection: vi.fn().mockReturnValue({ readMany }) } },
				{ provide: PreRegistrationService, useValue: { hasCheckedIn$: checkedIn } },
				{ provide: ModalController, useValue: createModalControllerMock() },
			],
		});
	});

	afterEach(() => { vi.useRealTimers(); });

	it('waits for slow reads, then checks each minute until a different bookable time is available', () => {
		const pending = new Subject<DateTimeSlot[]>();
		read.mockReturnValueOnce(pending)
			.mockReturnValueOnce(throwError(() => ({ code: 'unavailable' })))
			.mockReturnValueOnce(of([available]));
		const picker = open();
		vi.advanceTimersByTime(120_000);
		expect(picker.loading()).toBe(true);
		pending.next([current, slot('elapsed', now), { ...available, slotsReserved: 3 }, { ...available, enabled: false }]);
		pending.complete();
		vi.advanceTimersByTime(59_999);
		expect(read).toHaveBeenCalledOnce();
		vi.advanceTimersByTime(1);
		expect(read).toHaveBeenCalledTimes(2);
		expect(picker.loadFailed()).toBe(false);
		expect(picker.hasAlternatives()).toBe(false);
		vi.advanceTimersByTime(60_000);
		expect(picker.hasAlternatives()).toBe(true);
		window.dispatchEvent(new Event('online'));
		vi.advanceTimersByTime(120_000);
		expect(read).toHaveBeenCalledTimes(3);
		expect(open().hasAlternatives()).toBe(false);
		expect(read).toHaveBeenCalledTimes(4);
	});

	it.each(['check-in', 'closing the dialog'])('stops checking an empty schedule after %s', reason => {
		expect(open().hasAlternatives()).toBe(false);
		if (reason === 'check-in') checkedIn.next(true);
		else TestBed.resetTestingModule();
		document.dispatchEvent(new Event('visibilitychange'));
		vi.advanceTimersByTime(120_000);
		expect(read).toHaveBeenCalledOnce();
	});

	it('shows an initial failure instead of reporting that all slots are taken', () => {
		read.mockReturnValueOnce(throwError(() => ({ code: 'unavailable' })));
		expect(open().loadFailed()).toBe(true);
		vi.advanceTimersByTime(120_000);
		expect(read).toHaveBeenCalledOnce();
	});
});
