import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular/standalone';
import { BehaviorSubject } from 'rxjs';

import { DateTimeModalComponent } from './date-time-modal.component';
import {
	requireDefined,
	provideModalControllerMock,
} from '../../../../test-helpers';
import type { DateTimeSlot } from '@santashop/models';

describe('DateTimeModalComponent', () => {
	let component: DateTimeModalComponent;
	const create = vi.fn();
	const slots$ = new BehaviorSubject<DateTimeSlot[]>([]);

	beforeEach(() => {
		create.mockReset();
		slots$.next([]);
		TestBed.configureTestingModule({
			providers: [
				DateTimeModalComponent,
				provideModalControllerMock(),
				{ provide: AlertController, useValue: { create } },
			],
		});
		component = TestBed.inject(DateTimeModalComponent);
		component.slots$ = slots$;
		TestBed.tick();
	});

	it('groups appointments by Denver date across UTC midnight', () => {
		const early = createSlot('early', '2026-12-20T23:00:00Z', 3, 0);
		const late = createSlot('late', '2026-12-21T00:00:00Z', 3, 0);
		slots$.next([early, late]);

		const days = component.availableDays();
		expect(days).toEqual([Date.parse('2026-12-20T07:00:00Z')]);
		expect(
			component.availableSlotsByDay().get(requireDefined(days[0])),
		).toEqual([early, late]);
	});

	it('filters available slots, reports capacity, and dismisses a new selection', async (): Promise<void> => {
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		modal.dismiss.mockResolvedValue(true);
		const open: DateTimeSlot = {
			id: 'open',
			programYear: 2026,
			dateTime: new Date('2026-12-20T10:00:00'),
			enabled: true,
			maxSlots: 2,
			slotsReserved: 1,
		};
		slots$.next([open, { ...open, id: 'closed', enabled: false }]);

		expect(component.availableSlots()).toEqual([open]);
		expect(component.spotsRemaining(open)).toBe('1 spot');
		expect(component.spotsRemaining({ ...open, enabled: false })).toBe(
			'Unavailable',
		);
		await component.selectDateTime(open);
		expect(modal.dismiss).toHaveBeenCalledWith(open);
	});

	it('groups only enabled choices by day', () => {
		const first = createSlot('first', '2026-12-20T10:00:00', 3, 0);
		const second = createSlot('second', '2026-12-20T11:00:00', 3, 2);
		const nextDay = createSlot('next-day', '2026-12-21T10:00:00', 3, 0);
		slots$.next([
			first,
			second,
			nextDay,
			{ ...nextDay, id: 'disabled', enabled: false },
		]);

		const days = component.availableDays();
		const sameDaySlots = component
			.availableSlotsByDay()
			.get(requireDefined(days[0]));

		expect(days).toHaveLength(2);
		expect(sameDaySlots).toEqual([first, second]);
		expect(component.spotsRemaining({ ...second, slotsReserved: 3 })).toBe(
			'Unavailable',
		);
		expect(component.spotsRemaining({ ...first, slotsReserved: 1 })).toBe(
			'2 spots',
		);
	});

	it('requires confirmation before replacing an existing slot', async () => {
		const current = createSlot('current', '2026-12-20T10:00:00', 3, 0);
		const replacement = createSlot(
			'replacement',
			'2026-12-21T10:00:00',
			3,
			0,
		);
		component.currentSlot = current;
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		create.mockImplementation(async () => ({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'cancel' }),
		}));
		await component.selectDateTime(replacement);
		expect(modal.dismiss).not.toHaveBeenCalled();

		create.mockResolvedValueOnce({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'confirm' }),
		});
		await component.selectDateTime(replacement);
		expect(modal.dismiss).toHaveBeenCalledWith(replacement);
	});

	it('dismisses an explicit empty selection', async () => {
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		await component.selectDateTime();
		expect(modal.dismiss).toHaveBeenCalledWith(undefined);
	});
});

function createSlot(
	id: string,
	dateTime: string,
	maxSlots: number,
	slotsReserved: number,
): DateTimeSlot {
	return {
		id,
		programYear: 2026,
		dateTime: new Date(dateTime),
		enabled: true,
		maxSlots,
		slotsReserved,
	};
}
