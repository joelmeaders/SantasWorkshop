import { AppointmentSlots } from '@santashop/core/admin/firestore';
import { signal } from '@angular/core';
import { AlertController, ModalController } from '@santashop/core/ui';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { StaffAppointmentChange } from './staff-appointment-change';
import {
	provideModalControllerMock,
} from '../../../../test-helpers';
import type { DateTimeSlot } from '@santashop/models';

describe('StaffAppointmentChange', () => {
	let change: StaffAppointmentChange;
	const booked = signal<DateTimeSlot | undefined>(undefined);
	const create = vi.fn();
	const slots = signal<DateTimeSlot[]>([]);

	beforeEach(() => {
		create.mockReset();
		slots.set([]);
		TestBed.configureTestingModule({
			providers: [
				provideModalControllerMock(),
				{ provide: AppointmentSlots, useValue: { watch: (): typeof slots => slots } },
				{ provide: AlertController, useValue: { create } },
			],
		});
		booked.set(undefined);
		change = TestBed.runInInjectionContext(() => new StaffAppointmentChange(booked));
		TestBed.tick();
	});

	it('groups appointments by Denver date across UTC midnight', () => {
		const early = createSlot('early', '2026-12-20T23:00:00Z', 3, 0);
		const late = createSlot('late', '2026-12-21T00:00:00Z', 3, 0);
		slots.set([early, late]);

		const days = change.availableDays();
		expect(days).toMatchObject([{ dateKey: '2026-12-20', slots: [early, late] }]);
		const denver = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Denver' });
		expect(denver.format(days[0].dateTime)).toBe('2026-12-20');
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
		slots.set([open, { ...open, id: 'closed', enabled: false }]);

		expect(change.availableSlots()).toEqual([open]);
		expect(change.spotsRemaining(open)).toBe('1 spot');
		expect(change.spotsRemaining({ ...open, enabled: false })).toBe(
			'Unavailable',
		);
		await change.selectDateTime(open);
		expect(modal.dismiss).toHaveBeenCalledWith(open);
	});

	it('groups only enabled choices by day', () => {
		const first = createSlot('first', '2026-12-20T10:00:00', 3, 0);
		const second = createSlot('second', '2026-12-20T11:00:00', 3, 2);
		const nextDay = createSlot('next-day', '2026-12-21T10:00:00', 3, 0);
		slots.set([
			first,
			second,
			nextDay,
			{ ...nextDay, id: 'disabled', enabled: false },
		]);

		const days = change.availableDays();
		expect(days).toHaveLength(2);
		expect(days[0].slots).toEqual([first, second]);
		expect(days[1].slots).toEqual([nextDay]);
		expect(change.spotsRemaining({ ...second, slotsReserved: 3 })).toBe(
			'Unavailable',
		);
		expect(change.spotsRemaining({ ...first, slotsReserved: 1 })).toBe(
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
		booked.set(current);
		slots.set([current, replacement]);
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		create.mockImplementation(async () => ({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'cancel' }),
		}));
		await change.selectDateTime(replacement);
		expect(modal.dismiss).not.toHaveBeenCalled();

		create.mockResolvedValueOnce({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'confirm' }),
		});
		await change.selectDateTime(replacement);
		expect(modal.dismiss).toHaveBeenCalledWith(replacement);
	});

	it('only changes a booking after an explicit confirmation of a still available time', async () => {
		const modal = TestBed.inject(ModalController);
		const replacement = createSlot('next', '2020-12-21T10:00:00', 3, 0);
		booked.set(createSlot('current', '2020-12-20T10:00:00', 3, 0));
		slots.set([replacement]);
		for (const role of ['backdrop', undefined, 'confirm']) {
			create.mockResolvedValueOnce({
				present: vi.fn(),
				onDidDismiss: async () => {
					if (role === 'confirm') slots.set([{ ...replacement, slotsReserved: 3 }]);
					return { role };
				},
			});
			await change.selectDateTime(replacement);
			expect(change.choiceExpired()).toBe(role === 'confirm');
			expect(modal.dismiss).not.toHaveBeenCalled();
		}
		slots.set([replacement]);
		create.mockResolvedValueOnce({
			present: vi.fn(),
			onDidDismiss: async () => ({ role: 'confirm' }),
		});
		await change.selectDateTime(replacement);
		expect(change.choiceExpired()).toBe(false);
		expect(modal.dismiss).toHaveBeenCalledExactlyOnceWith(replacement);
	});

	it('dismisses an explicit empty selection', async () => {
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		await change.selectDateTime();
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
