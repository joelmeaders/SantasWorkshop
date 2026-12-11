import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
	provideTranslateServiceMock,
	provideActivatedRouteMock,
} from '../../../../../test-helpers';
import { ScheduleCardComponent } from './schedule-card.component';

describe('ScheduleCardComponent', () => {
	let component: ScheduleCardComponent;
	let fixture: ComponentFixture<ScheduleCardComponent>;

	beforeEach(async () => {
		vi.spyOn(Date, 'now').mockReturnValue(
			new Date('2025-11-01T00:00:00Z').valueOf(),
		);
		await TestBed.configureTestingModule({
			imports: [ScheduleCardComponent],
			providers: [
				provideTranslateServiceMock(),
				provideActivatedRouteMock(),
			],
		}).compileComponents();

		fixture = TestBed.createComponent(ScheduleCardComponent);
		component = fixture.componentInstance;
		await fixture.whenStable();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('renders exactly the available slots across times, capacity and enabled state', async () => {
		const now = Date.now();
		const selected = vi.fn();
		component.selectRequested.subscribe(selected);
		fixture.componentRef.setInput('canChooseDateTime', true);
		const slotInput = fc.tuple(
			fc.oneof(
				fc.constantFrom(-1, 0, 1),
				fc.integer({ min: -86400000, max: 172800000 }),
			),
			fc.boolean(),
			fc.integer({ min: 1, max: 20 }),
			fc.option(fc.integer({ min: 0, max: 25 }), { nil: undefined }),
		);
		await fc.assert(
			fc.asyncProperty(
				fc.array(slotInput, { maxLength: 12 }),
				async (inputs) => {
					const slots = inputs.map(
						(
							[offset, enabled, maxSlots, slotsReserved],
							index,
						) => ({
							id: String(index),
							programYear: 2025,
							dateTime: new Date(now + offset),
							enabled,
							maxSlots,
							slotsReserved,
						}),
					);
					const expectedIds = inputs.flatMap(
						([offset, enabled, capacity, reserved], i) =>
							offset > 0 && enabled && (reserved ?? 0) < capacity
								? [String(i)]
								: [],
					);
					fixture.componentRef.setInput('slots', slots);
					await fixture.whenStable();
					expect(
						component.availableSlots().map((slot) => slot.id),
					).toEqual(expectedIds);
					const rows = Array.from(
						(fixture.nativeElement as HTMLElement).querySelectorAll(
							'[data-select-slot-id]',
						),
					);
					expect(
						rows
							.map((row) =>
								row.getAttribute('data-select-slot-id'),
							)
							.sort(),
					).toEqual([...expectedIds].sort());
					expect(
						rows.every((row) => row.tagName === 'ION-ITEM'),
					).toBe(true);
					for (const slot of slots.filter(
						(slot) =>
							!slot.enabled || slot.dateTime.valueOf() <= now,
					))
						component.select(slot);
					expect(selected).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261210,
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
			},
		);
	});

	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('removes slots when their start time arrives while the picker stays open', async () => {
		const start = Date.now() + 1000;
		fixture.componentRef.setInput('canChooseDateTime', true);
		fixture.componentRef.setInput('slots', [
			{
				id: 'expiring',
				programYear: 2025,
				enabled: true,
				dateTime: new Date(start),
				maxSlots: 10,
			},
		]);
		component.open();
		await fixture.whenStable();
		expect(component.availableSlots()).toHaveLength(1);
		vi.mocked(Date.now).mockReturnValue(start);
		await vi.waitFor(() => expect(component.availableSlots()).toEqual([]), {
			timeout: 2500,
		});
		await fixture.whenStable();
		expect(
			fixture.nativeElement.querySelector(
				'[data-select-slot-id="expiring"]',
			),
		).toBeNull();
	});

	it('shows a loading status until appointment availability arrives', async () => {
		fixture.componentRef.setInput('canChooseDateTime', true);
		await fixture.whenStable();

		expect(
			fixture.nativeElement.querySelector('[data-schedule-loading]'),
		).not.toBeNull();
		expect(fixture.nativeElement.querySelector('ion-note')).toBeNull();

		fixture.componentRef.setInput('slots', []);
		await fixture.whenStable();

		expect(
			fixture.nativeElement.querySelector('[data-schedule-loading]'),
		).toBeNull();
		expect(fixture.nativeElement.querySelector('ion-note')).not.toBeNull();
	});

	it('groups available slots by their Denver calendar day', async () => {
		fixture.componentRef.setInput('canChooseDateTime', true);
		fixture.componentRef.setInput('slots', [
			{
				id: 'morning',
				programYear: 2025,
				dateTime: new Date('2025-12-01T10:00:00'),
				maxSlots: 10,
				enabled: true,
			},
			{
				id: 'afternoon',
				programYear: 2025,
				dateTime: new Date('2025-12-01T14:00:00'),
				maxSlots: 10,
				enabled: true,
			},
			{
				id: 'next-day',
				programYear: 2025,
				dateTime: new Date('2025-12-02T10:00:00'),
				maxSlots: 10,
				enabled: true,
			},
		]);
		await fixture.whenStable();

		expect(
			component
				.availableSlotDays()
				.map((day) => day.slots.map((slot) => slot.id)),
		).toEqual([['morning', 'afternoon'], ['next-day']]);
		expect(
			fixture.nativeElement.querySelectorAll('ion-accordion'),
		).toHaveLength(2);
	});
	it('keeps slots on the Denver day even when UTC has reached the next day', async () => {
		fixture.componentRef.setInput('canChooseDateTime', true);
		fixture.componentRef.setInput('slots', [
			{
				id: 'early',
				programYear: 2026,
				dateTime: new Date('2026-12-12T23:00:00Z'),
				maxSlots: 10,
				enabled: true,
			},
			{
				id: 'late',
				programYear: 2026,
				dateTime: new Date('2026-12-13T00:00:00Z'),
				maxSlots: 10,
				enabled: true,
			},
		]);
		await fixture.whenStable();
		expect(component.availableSlotDays().map((day) => day.key)).toEqual([
			'2026-12-12',
		]);
		const text = fixture.nativeElement.textContent;
		expect(text).toContain('Saturday, December 12, 2026');
		expect(text).toContain('5PM - 6PM');
	});

	it('cancels changing an existing appointment without selecting a new slot', async () => {
		fixture.componentRef.setInput('canChooseDateTime', true);
		fixture.componentRef.setInput('dateTimeSlot', {
			id: 'current',
			programYear: 2025,
			dateTime: new Date('2025-12-01T10:00:00'),
			maxSlots: 10,
			enabled: true,
		});
		component.open();
		await fixture.whenStable();

		expect(component.expanded()).toBe(true);
		(
			fixture.nativeElement.querySelector(
				'[data-cancel-schedule-change]',
			) as HTMLElement
		).click();
		await fixture.whenStable();

		expect(component.expanded()).toBe(false);
	});
});
