import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	buildDateRange,
	createHourlyScheduleSlots,
	parseLocalDateInput,
} from './schedule-generator';

const date = fc.tuple(
	fc.integer({ min: 2020, max: 2040 }),
	fc.integer({ min: 0, max: 11 }),
	fc.integer({ min: 1, max: 28 }),
);
const seed = 20261210;
const denver = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'America/Denver',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	hourCycle: 'h23',
});

describe('schedule-generator', () => {
	it('parses a local calendar date and includes each day exactly once', () => {
		fc.assert(
			fc.property(
				date,
				fc.integer({ min: 0, max: 40 }),
				([year, month, day], span) => {
					const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
					const first = parseLocalDateInput(key);
					expect(first).toEqual(new Date(year, month, day));
					const last = new Date(year, month, day + span);
					expect(buildDateRange(first, last)).toEqual(
						Array.from(
							{ length: span + 1 },
							(_, i) => new Date(year, month, day + i),
						),
					);
					if (span)
						expect(() => buildDateRange(last, first)).toThrowError(
							'Start date must be on or before end date.',
						);
				},
			),
			{ seed, numRuns: 60 },
		);
	});
	it('generates exactly one Denver slot for every unique day and requested hour', () => {
		fc.assert(
			fc.property(
				date,
				fc.array(fc.integer({ min: 0, max: 5 }), {
					minLength: 1,
					maxLength: 8,
				}),
				fc.integer({ min: 8, max: 14 }),
				fc.integer({ min: 0, max: 4 }),
				fc.integer({ min: 0, max: 300 }),
				fc.option(fc.boolean(), { nil: undefined }),
				(
					[year, month, day],
					offsets,
					startHour,
					span,
					capacity,
					enabled,
				) => {
					const endHour = startHour + span;
					const slots = createHourlyScheduleSlots({
						programYear: year,
						dates: offsets.map(
							(offset, i) =>
								new Date(year, month, day + offset, i),
						),
						capacity,
						startHour,
						endHour,
						enabled,
					});
					const expected = [...new Set(offsets)]
						.sort((a, b) => a - b)
						.flatMap((offset) =>
							Array.from({ length: span + 1 }, (_, i) => {
								const d = new Date(year, month, day + offset);
								return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(startHour + i).padStart(2, '0')}`;
							}),
						);
					expect(slots).toHaveLength(expected.length);
					expect(
						slots.map((slot) => {
							const parts = Object.fromEntries(
								denver
									.formatToParts(slot.dateTime)
									.map((p) => [p.type, p.value]),
							);
							return `${parts['year']}-${parts['month']}-${parts['day']} ${parts['hour']}`;
						}),
					).toEqual(expected);
					for (const slot of slots)
						expect(slot).toMatchObject({
							programYear: year,
							maxSlots: capacity,
							slotsReserved: 0,
							enabled: enabled ?? true,
						});
				},
			),
			{
				seed,
				numRuns: 50,
				examples: [
					[[2025, 11, 12], [0, 1], 10, 2, 40, undefined],
					[[2026, 6, 12], [0, 0], 10, 0, 10, undefined],
				],
			},
		);
	});
	it('rejects impossible dates instead of previewing a different day', () => {
		for (const date of ['2025-02-29', '2026-04-31', '2026-13-01']) {
			expect(() => parseLocalDateInput(date)).toThrow(/Invalid date/);
		}
		expect(parseLocalDateInput('2028-02-29')).toEqual(new Date(2028, 1, 29));
	});

	it('rejects incomplete dates and invalid schedule ranges before creating any slots', () => {
		const base = {
			programYear: 2026,
			dates: [new Date(2026, 11, 12)],
			capacity: 10,
			startHour: 8,
			endHour: 18,
		};
		fc.assert(
			fc.property(fc.integer({ min: 1, max: 23 }), (hour) => {
				expect(() => parseLocalDateInput('2026-' + hour)).toThrow(
					/Invalid date/,
				);
				for (const invalid of [
					{ dates: [] },
					{ programYear: 2026.5 },
					{ capacity: -hour },
					{ startHour: -hour },
					{ endHour: 23 + hour },
					{ startHour: hour, endHour: hour - 1 },
				]) {
					expect(() =>
						createHourlyScheduleSlots({ ...base, ...invalid }),
					).toThrow(TypeError);
				}
			}),
			{ seed, numRuns: 12 },
		);
	});
});
