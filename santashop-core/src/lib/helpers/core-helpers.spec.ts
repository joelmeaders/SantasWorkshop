import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Child } from '@santashop/models';
import {
	ageValid,
	firstNameValid,
	lastNameValid,
	validateChild,
} from './child.validators';
import { CommonForms } from './common-forms';
import {
	dateToCalendarString,
	dateToTimestamp,
	getAgeFromDate,
	MAX_BIRTHDATE,
	MIN_BIRTHDATE,
	timestampToDate,
	yyyymmddToLocalDate,
} from './date-time';
import { deepCopy } from './methods';
import { timestampDateFix } from '../services/_firestore-wrapper';

describe('core helpers', () => {
	afterEach(() => vi.useRealTimers());

	it('builds shared form messages and a form builder', () => {
		expect(CommonForms.formBuilder()).toBeTruthy();
		expect(CommonForms.messages(2, 20)).toEqual({
			required: { type: 'required', message: 'This field is required' },
			minLength: {
				type: 'minlength',
				message: 'Must be between 2-20 characters',
			},
			maxLength: {
				type: 'maxlength',
				message: 'Must be between 2-20 characters',
			},
		});
	});

	const year = fc.integer({ min: 1900, max: 2050 });
	it('keeps each calendar day stable through local dates, UTC midnight and timestamp conversions', () => {
		const dates = fc.date({
			min: new Date('1900-01-01'),
			max: new Date('2050-12-31'),
			noInvalidDate: true,
		});
		expect(() => dateToCalendarString(new Date(NaN))).toThrow(RangeError);
		fc.assert(
			fc.property(dates, (date) => {
				const day = date.toISOString().slice(0, 10);
				const local = yyyymmddToLocalDate(day);
				const noon = new Date(day + 'T12:00:00');
				expect(local).toEqual(new Date(day + 'T00:00:00'));
				expect(dateToCalendarString(new Date(day))).toBe(day);
				expect(dateToCalendarString(noon)).toBe(day);
				const stored = dateToTimestamp(date);
				expect(stored.toDate()).toEqual(date);
				for (const asDate of [timestampToDate, timestampDateFix]) {
					expect(asDate(stored as unknown as Date)).toEqual(date);
					expect(asDate(noon)).toBe(noon);
					expect(
						asDate({ toDate: () => date } as unknown as Date),
					).toBe(date);
				}
			}),
			{
				seed: 20261211,
				numRuns: 60,
				examples: [
					'2016-12-31',
					'2017-01-01',
					'2017-01-02',
					'2020-02-29',
					'2026-12-10',
					'2026-12-15',
				].map((day) => [new Date(day)] as [Date]),
			},
		);
	});
	it('increments age on the birthday', () => {
		const month = fc.integer({ min: 0, max: 11 });
		const day = fc.integer({ min: 1, max: 28 });
		const years = fc.integer({ min: 1, max: 100 });
		fc.assert(
			fc.property(year, month, day, years, (y, m, d, age) => {
				const birthday = new Date(y, m, d);
				expect(
					getAgeFromDate(birthday, new Date(y + age, m, d - 1)),
				).toBe(age - 1);
				expect(getAgeFromDate(birthday, new Date(y + age, m, d))).toBe(
					age,
				);
			}),
			{ seed: 20261210 },
		);
	});
	it('deep copies arrays, dates, nested objects, and primitives', () => {
		const source = {
			children: [{ name: 'Ada' }],
			date: new Date('2026-12-01T00:00:00Z'),
			count: 1,
		};
		const copy = deepCopy(source);

		expect(copy).toEqual(source);
		expect(copy).not.toBe(source);
		expect(copy.children).not.toBe(source.children);
		expect(copy.children[0]).not.toBe(source.children[0]);
		expect(copy.date).not.toBe(source.date);
		expect(deepCopy(null)).toBeNull();
	});

	it('includes the entire eligible birth year for both stored and local dates', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 7, 1));
		expect(MIN_BIRTHDATE()).toEqual(new Date(2015, 0, 1));
		expect(ageValid(MAX_BIRTHDATE())).toBe(true);
		expect(ageValid(MIN_BIRTHDATE())).toBe(true);
		expect(ageValid(new Date(NaN), 2030)).toBe(false);
		fc.assert(
			fc.property(year, (y) => {
				const first = new Date(y - 11, 0, 1);
				const last = new Date(y, 11, 31);
				expect(MIN_BIRTHDATE(y)).toEqual(first);
				expect(MAX_BIRTHDATE(y)).toEqual(last);
				expect(ageValid(first, y)).toBe(true);
				expect(ageValid(new Date(Date.UTC(y - 11, 0, 1)), y)).toBe(
					true,
				);
				expect(ageValid(new Date(y - 12, 11, 31), y)).toBe(false);
				expect(ageValid(last, y)).toBe(true);
				expect(ageValid(new Date(y + 1, 0, 1), y)).toBe(false);
			}),
			{ seed: 20261213, examples: [[2026], [2030]] },
		);
	});
	it('validates age and both name limits without mutating the child', () => {
		const length = fc.integer({ min: 0, max: 30 });
		const years = fc.integer({ min: 0, max: 26 });
		fc.assert(
			fc.property(length, length, years, (first, last, age) => {
				const firstName = 'A'.repeat(first),
					lastName = 'L'.repeat(last);
				const child = {
					firstName,
					lastName,
					dateOfBirth: new Date(2026 - age, 0, 1),
					enabled: false,
				} as Child;
				const validFirst = first >= 2 && first <= 20;
				const validLast = last >= 2 && last <= 25;
				expect(firstNameValid(firstName)).toBe(validFirst);
				expect(lastNameValid(lastName)).toBe(validLast);
				const validate = (): Child => validateChild(child, 2026);
				if (age >= 12)
					expect(validate).toThrow(
						expect.objectContaining({ code: 'invalid_age' }),
					);
				else if (!validFirst)
					expect(validate).toThrow(
						expect.objectContaining({ code: 'invalid_firstname' }),
					);
				else if (!validLast)
					expect(validate).toThrow(
						expect.objectContaining({ code: 'invalid_lastname' }),
					);
				else expect(validate()).toEqual({ ...child, enabled: true });
				expect(child.enabled).toBe(false);
			}),
			{
				seed: 20261213,
				examples: [
					[3, 8, 26],
					[1, 8, 8],
					[3, 1, 8],
					[2, 2, 0],
					[20, 25, 11],
					[21, 26, 12],
				],
			},
		);
	});
});
