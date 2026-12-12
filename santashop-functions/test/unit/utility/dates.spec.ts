import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { getAgeFromDate, getAgeGroupFromAge } from '../../../src/utility/dates';
import { AgeGroup } from '@santashop/models';

describe('dates utility', () => {
	it('age increases exactly on the birthday', () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 1900, max: 2050 }),
				fc.integer({ min: 0, max: 11 }),
				fc.integer({ min: 2, max: 28 }),
				fc.integer({ min: 1, max: 100 }),
				(year, month, day, age) => {
					const birthday = new Date(year, month, day);
					expect(
						getAgeFromDate(
							birthday,
							new Date(year + age, month, day - 1),
						),
					).toBe(age - 1);
					expect(
						getAgeFromDate(
							birthday,
							new Date(year + age, month, day),
						),
					).toBe(age);
				},
			),
			{ seed: 20261210, numRuns: 100 },
		);
	});
	it('maps every supported age and rejects ages outside the range', () => {
		const groups = [
			AgeGroup.age02,
			AgeGroup.age35,
			AgeGroup.age68,
			AgeGroup.age911,
		];
		fc.assert(
			fc.property(fc.integer({ min: -100, max: 100 }), (age) => {
				if (age < 0 || age >= 12)
					expect(() => getAgeGroupFromAge(age)).toThrowError(
						'invalid age',
					);
				else
					expect(getAgeGroupFromAge(age)).toBe(
						groups[Math.floor(age / 3)],
					);
			}),
			{
				seed: 20261210,
				numRuns: 100,
				examples: Array.from({ length: 14 }, (_, index) => [index - 1]),
			},
		);
	});
});
