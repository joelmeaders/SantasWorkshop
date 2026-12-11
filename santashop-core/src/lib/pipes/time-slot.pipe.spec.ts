import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { TimeSlotPipe } from './time-slot.pipe';

describe('TimeSlotPipe', () => {
	let pipe: TimeSlotPipe;

	beforeEach(() => {
		pipe = new TimeSlotPipe();
	});

	it('uses Denver daylight saving time for summer slots', () => {
		expect(pipe.transform('2026-07-12T16:00:00Z')).toBe('10AM - 11AM');
	});
	it('resolves each endpoint across a daylight-saving transition', () => {
		expect(pipe.transform('2026-03-08T08:00:00Z')).toBe('1AM - 3AM');
	});

	it('formats winter Denver hours consistently for date, string, and timestamp inputs', () => {
		const label = (hour: number): string =>
			`${hour % 12 || 12}${hour < 12 ? 'AM' : 'PM'}`;
		fc.assert(
			fc.property(
				fc.integer({ min: 0, max: 23 }),
				fc.integer({ min: 0, max: 59 }),
				(hour, minute) => {
					// Denver stays at UTC-7 on this winter test day.
					const date = new Date(
						Date.UTC(2024, 0, 1, hour + 7, minute),
					);
					const expected = `${label(hour)} - ${label((hour + 1) % 24)}`;
					expect(pipe.transform(date)).toBe(expected);
					expect(pipe.transform(date.toISOString())).toBe(expected);
					const offsetInput = `2024-01-01T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00-07:00`;
					expect(pipe.transform(offsetInput)).toBe(expected);
					expect(pipe.transform(date.getTime())).toBe(expected);
				},
			),
			{
				seed: 20261211,
				numRuns: 40,
				examples: Array.from(
					{ length: 24 },
					(_, hour): [number, number] => [hour, 0],
				),
			},
		);
	});

	it('should handle timezone parameter', () => {
		const date = new Date('2024-01-01T10:00:00Z');
		const result = pipe.transform(date, 'MST');
		expect(result).toContain('AM - ');
		expect(result).toContain('AM');
	});

	it('should return empty string for null/undefined', () => {
		expect(pipe.transform(null as any)).toBe('');
		expect(pipe.transform(undefined as any)).toBe('');
	});
});
