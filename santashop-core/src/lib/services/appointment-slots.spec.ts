import { TestBed } from '@angular/core/testing';
import { PROGRAM_YEAR } from '../tokens';
import { FireRepoLite } from './fire-repo-lite.service';
import type { DateTimeSlot } from '@santashop/models';
import { where } from 'firebase/firestore';
import { Subject, firstValueFrom, of, Observable } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppointmentSlots } from './appointment-slots';

describe('AppointmentSlots', () => {
	const readMany = vi.fn();
	const collection = vi.fn().mockReturnValue({ readMany });
	const yearFilter = { fixture: 'program-year' } as unknown as ReturnType<
		typeof where
	>;
	const enabledFilter = { fixture: 'enabled' } as unknown as ReturnType<
		typeof where
	>;

	beforeEach(() => {
		readMany.mockReset();
		collection.mockClear();
		vi.mocked(where)
			.mockReset()
			.mockReturnValueOnce(yearFilter)
			.mockReturnValueOnce(enabledFilter);
		TestBed.configureTestingModule({
			providers: [
				AppointmentSlots,
				{ provide: PROGRAM_YEAR, useValue: 2026 },
				{ provide: FireRepoLite, useValue: { collection } },
			],
		});
	});

	it.each(['last close', 'session end'])('shares the latest offers and releases the listener on %s', reason => {
		const attach = vi.fn();
		const detach = vi.fn();
		const slots = new Subject<DateTimeSlot[]>();
		readMany.mockReturnValue(new Observable(subscriber => {
			attach();
			slots.subscribe(subscriber);
			return detach;
		}));
		const { availableSlots$ } = TestBed.inject(AppointmentSlots);
		const first = vi.fn();
		const second = vi.fn();
		const completed = vi.fn();
		const one = availableSlots$.subscribe({ next: first, complete: completed });
		slots.next([]);
		const two = availableSlots$.subscribe({ next: second, complete: completed });
		expect(second).toHaveBeenCalledWith([]);
		const updated = [{ id: 'sat', programYear: 2026, dateTime: new Date(), maxSlots: 10, enabled: true }];
		slots.next(updated);
		expect(first).toHaveBeenLastCalledWith(updated);
		expect(second).toHaveBeenLastCalledWith(updated);
		expect(attach).toHaveBeenCalledOnce();
		if (reason === 'last close') {
			one.unsubscribe();
			expect(detach).not.toHaveBeenCalled();
			two.unsubscribe();
		} else {
			TestBed.resetTestingModule();
			expect(completed).toHaveBeenCalledTimes(2);
		}
		expect(detach).toHaveBeenCalledOnce();
		expect(slots.observed).toBe(false);
	});

	it('converts Firestore timestamps and orders enabled current-season slots', async () => {
		const later = new Date('2026-12-16T18:00:00.000Z');
		const earlier = new Date('2026-12-16T16:00:00.000Z');
		readMany.mockReturnValue(
			of([
				{
					id: 'later',
					programYear: 2026,
					dateTime: { toDate: (): Date => later },
					maxSlots: 10,
					enabled: true,
				},
				{
					id: 'earlier',
					programYear: 2026,
					dateTime: { toDate: (): Date => earlier },
					maxSlots: 10,
					enabled: true,
				},
			] as unknown as DateTimeSlot[]),
		);

		const service = TestBed.inject(AppointmentSlots);
		const slots = await firstValueFrom(service.availableSlots$);

		expect(collection).toHaveBeenCalledWith('dateTimeSlots');
		expect(vi.mocked(where).mock.calls).toEqual([
			['programYear', '==', 2026],
			['enabled', '==', true],
		]);
		expect(readMany).toHaveBeenCalledWith(
			[yearFilter, enabledFilter],
			'id',
		);
		expect(slots.map((slot) => slot.id)).toEqual(['earlier', 'later']);
		expect(slots[0]?.dateTime).toEqual(earlier);
	});
});
