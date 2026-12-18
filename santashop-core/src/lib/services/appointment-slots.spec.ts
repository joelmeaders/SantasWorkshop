import { runInInjectionContext, createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PROGRAM_YEAR } from '../tokens';
import { FireRepoLite } from './fire-repo-lite.service';
import type { DateTimeSlot } from '@santashop/models';
import { where } from 'firebase/firestore/lite';
import { defer, Subject, of, Observable } from 'rxjs';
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

	function openPicker(): { close(): void; slots: ReturnType<AppointmentSlots['watch']> } {
		const scope = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
		const service = TestBed.inject(AppointmentSlots);
		return { close: (): void => scope.destroy(), slots: runInInjectionContext(scope, () => service.watch()) };
	}

	it.each(['last close', 'session end'])('shares pending offers and releases the request on %s', reason => {
		const attach = vi.fn();
		const detach = vi.fn();
		const slots = new Subject<DateTimeSlot[]>();
		readMany.mockReturnValue(new Observable(subscriber => {
			attach();
			slots.subscribe(subscriber);
			return detach;
		}));
		const one = openPicker();
		expect(one.slots()).toBeUndefined();
		slots.next([]);
		const two = openPicker();
		expect(two.slots()).toEqual([]);
		const updated = [{ id: 'sat', programYear: 2026, dateTime: new Date(), maxSlots: 10, enabled: true }];
		slots.next(updated);
		expect(one.slots()).toEqual(updated);
		expect(two.slots()).toEqual(updated);
		expect(attach).toHaveBeenCalledOnce();
		if (reason === 'last close') {
			one.close();
			expect(detach).not.toHaveBeenCalled();
			two.close();
		} else {
			TestBed.resetTestingModule();
			expect(detach).toHaveBeenCalledOnce();
			one.close();
			two.close();
		}
		expect(detach).toHaveBeenCalledOnce();
	});

	it('drops stale offers on reopen and recovers from a failed read', () => {
		const previous = new Subject<DateTimeSlot[]>();
		const current = new Subject<DateTimeSlot[]>();
		let source = previous;
		readMany.mockReturnValue(defer(() => source));
		const first = openPicker();
		previous.next([]);
		expect(first.slots()).toEqual([]);
		previous.error(new Error('Unavailable'));
		expect(first.slots()).toBeNull();
		first.close();
		source = current;
		const second = openPicker();
		expect(second.slots()).toBeUndefined();
		current.next([]);
		expect(second.slots()).toEqual([]);
		second.close();
	});

	it('reads fresh choices on reopen after a completed request', () => {
		const available = { id: 'sat', programYear: 2026, dateTime: new Date(), maxSlots: 10, enabled: true };
		const read = vi.fn().mockReturnValueOnce(of([])).mockReturnValue(of([available]));
		readMany.mockReturnValue(defer(() => read()));
		const first = openPicker();
		expect(first.slots()).toEqual([]);
		first.close();
		const reopened = openPicker();
		expect(reopened.slots()).toEqual([available]);
		reopened.close();
	});

	it('converts Firestore timestamps and orders enabled current-season slots', () => {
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

		const picker = openPicker();
		const slots = picker.slots();
		picker.close();

		expect(collection).toHaveBeenCalledWith('dateTimeSlots');
		expect(vi.mocked(where).mock.calls).toEqual([
			['programYear', '==', 2026],
			['enabled', '==', true],
		]);
		expect(readMany).toHaveBeenCalledWith(
			[yearFilter, enabledFilter],
			'id',
		);
		expect(slots?.map((slot) => slot.id)).toEqual(['earlier', 'later']);
		expect(slots?.[0]?.dateTime).toEqual(earlier);
	});
});
