import {
	createComponentWithoutTemplate,
	type ComponentInputs,
} from '../../../../../test-helpers/vitest';
import * as fc from 'fast-check';
import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';

import type { DateTimeSlot } from '@santashop/models';
import { BehaviorSubject, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	createModalControllerMock,
	provideTranslateServiceMock,
} from '../../../test-helpers';
import { ChangeDatetimeModalComponent } from './confirmation/change-datetime-modal/change-datetime-modal.component';
import { ScheduleCardComponent } from './overview/schedule-card/schedule-card.component';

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
	let card: ComponentInputs<ScheduleCardComponent>;

	let schedule: ScheduleCardComponent;
	let change: ChangeDatetimeModalComponent;

	let slots: BehaviorSubject<DateTimeSlot[]>;
	const modalController = createModalControllerMock();
	const selected = vi.fn();
	function setSlots(values: DateTimeSlot[]): void {
		card.setInput('slots', values);
		slots.next(values);
	}
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
		vi.setSystemTime(now);
		selected.mockClear();
		modalController.dismiss.mockClear();
		TestBed.configureTestingModule({
			providers: [
				ChangeDatetimeModalComponent,
				provideTranslateServiceMock(),
				{ provide: ModalController, useValue: modalController },
			],
		});
		card = createComponentWithoutTemplate(ScheduleCardComponent);

		schedule = card.instance;
		change = TestBed.inject(ChangeDatetimeModalComponent);
		slots = new BehaviorSubject<DateTimeSlot[]>([]);
		card.setInput('canChooseDateTime', true);
		schedule.selectRequested.subscribe(selected);
		change.currentSlot = current;
		change.availableSlots = slots;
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
				setSlots(values);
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
			setSlots(values);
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
		setSlots([slot('expiring', start)]);
		expect(schedule.availableSlots()).toHaveLength(1);
		vi.advanceTimersByTime(1000);
		expect(schedule.availableSlots()).toEqual([]);
		expect(change.filteredSlots()).toEqual([]);
	});
	it('excludes the current appointment when deciding whether an alternative exists', () => {
		setSlots([
			current,
			{ ...available, slotsReserved: 3 },
			slot('disabled', now + 1000, false),
		]);
		expect(change.hasAlternatives()).toBe(false);
		setSlots([current, available]);
		expect(change.hasAlternatives()).toBe(true);
		setSlots([]);
		expect(change.hasAlternatives()).toBe(false);
		expect(modalController.dismiss).not.toHaveBeenCalled();
	});
	it('distinguishes loading and failure from no availability', () => {
		const pending = new Subject<DateTimeSlot[]>();
		change.availableSlots = pending;
		TestBed.tick();
		expect(change.loading()).toBe(true);
		expect(change.loadFailed()).toBe(false);
		expect(schedule.slotsLoading()).toBe(true);
		pending.error(new Error('Unavailable'));
		expect(change.loading()).toBe(false);
		expect(change.loadFailed()).toBe(true);
		setSlots([]);
		expect(schedule.slotsLoading()).toBe(false);
		expect(schedule.availableSlots()).toEqual([]);
	});
	it('ignores the old availability stream after replacement', () => {
		change.availableSlots = new BehaviorSubject([available]);
		TestBed.tick();
		expect(change.filteredSlots()).toEqual([available]);
		slots.next([current]);

		expect(change.availableDays()).toHaveLength(1);
		expect(change.availableDays()[0].slots).toEqual([available]);
	});
	it('rechecks a stale click against the latest offers and the booked appointment', async () => {
		setSlots([current, available]);
		await change.selectSlot(current);
		for (const latest of [
			[],
			[{ ...available, slotsReserved: available.maxSlots }],
			[{ ...available, dateTime: new Date(available.dateTime.valueOf() + 60_000) }],
		]) {
			setSlots(latest);
			schedule.select(available);
			await change.selectSlot(available);
		}
		expect(selected).not.toHaveBeenCalled();
		expect(modalController.dismiss).not.toHaveBeenCalled();
		setSlots([available]);
		card.setInput('busy', true);
		schedule.select(available);
		card.setInput('busy', false);
		card.setInput('canChooseDateTime', false);
		schedule.select(available);
		expect(selected).not.toHaveBeenCalled();
	});
	it('distinguishes cancellation from an explicit change', async () => {
		card.setInput('dateTimeSlot', current);
		schedule.open();
		setSlots([available]);
		expect(schedule.expanded()).toBe(true);
		schedule.collapse();
		expect(schedule.expanded()).toBe(false);
		expect(selected).not.toHaveBeenCalled();
		schedule.open();
		schedule.select(available);
		expect(selected).toHaveBeenCalledExactlyOnceWith(available);
		expect(schedule.expanded()).toBe(false);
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
