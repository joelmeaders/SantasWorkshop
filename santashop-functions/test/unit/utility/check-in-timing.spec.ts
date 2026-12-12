import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	summarizeCheckInTiming,
	type TimingPair,
} from '../../../src/utility/check-in-timing';

const timeZone = 'America/Denver';
const appointment = new Date('2026-12-13T02:00:00Z');

function paired(minutes: number): TimingPair {
	return {
		kind: 'paired',
		appointment,
		checkedIn: new Date(appointment.getTime() + minutes * 60_000),
	};
}

describe('summarizeCheckInTiming', () => {
	it('groups by the scheduled Denver date and keeps exact timing boundaries', () => {
		const result = summarizeCheckInTiming(
			[
				...[-31, -30, -5.1, -5, 5, 5.1, 30, 31].map(paired),
				{ kind: 'walkIn' },
				{ kind: 'unpaired' },
			],
			timeZone,
		);
		expect(result).toEqual({
			paired: 8,
			walkIns: 1,
			unpaired: 1,
			buckets: [1, 2, 2, 2, 1],
			days: [
				{
					date: '2026-12-12',
					paired: 8,
					early: 3,
					onTime: 2,
					late: 3,
					meanMinutes: 0,
				},
			],
		});
	});

	it('counts each paired arrival exactly once whether early, within range, or late', () => {
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: -2880, max: 2880 })),
				(minutes) => {
					const report = summarizeCheckInTiming(
						minutes.map(paired),
						timeZone,
					);
					expect(report.paired).toBe(minutes.length);
					expect(
						report.buckets.reduce((sum, count) => sum + count, 0),
					).toBe(minutes.length);
					expect(
						report.days.reduce(
							(sum, day) =>
								sum + day.early + day.onTime + day.late,
							0,
						),
					).toBe(minutes.length);
				},
			),
			{ seed: 20261212 },
		);
	});
});
