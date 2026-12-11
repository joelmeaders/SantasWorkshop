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

	it('converts dates and timestamps and parses local calendar dates', () => {
		const date = new Date('2026-12-10T12:00:00Z');
		expect(dateToTimestamp(date).toDate()).toEqual(date);
		expect(timestampToDate({ toDate: () => date } as unknown as Date)).toBe(
			date,
		);
		expect(timestampToDate(date)).toBe(date);
		const local = yyyymmddToLocalDate('2026-12-15');
		expect([
			local.getFullYear(),
			local.getMonth(),
			local.getDate(),
		]).toEqual([2026, 11, 15]);
	});

	it('serializes birth dates without shifting the calendar day', () => {
		expect(dateToCalendarString(new Date(Date.UTC(2016, 11, 31)))).toBe(
			'2016-12-31',
		);
		expect(dateToCalendarString(new Date(Date.UTC(2017, 0, 1)))).toBe(
			'2017-01-01',
		);
		expect(dateToCalendarString(new Date(2017, 0, 2, 12))).toBe(
			'2017-01-02',
		);
	});

	it('age increments on the birthday across years', () => {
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

	it('validates child age and name limits without mutating the input', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 7, 1));
		const child = {
			firstName: 'Ada',
			lastName: 'Lovelace',
			dateOfBirth: new Date(2018, 0, 1),
			enabled: false,
		} as Child;

		const result = validateChild(child);
		expect(result).not.toBe(child);
		expect(result.enabled).toBe(true);
		expect(child.enabled).toBe(false);
		expect(ageValid(MIN_BIRTHDATE())).toBe(true);
		expect(ageValid(MAX_BIRTHDATE())).toBe(true);
		expect(MIN_BIRTHDATE()).toEqual(new Date(2015, 0, 1));
		expect(ageValid(new Date(2015, 0, 1))).toBe(true);
		expect(ageValid(new Date(2014, 11, 31))).toBe(false);
		expect(MIN_BIRTHDATE(2030)).toEqual(new Date(2019, 0, 1));
		expect(MAX_BIRTHDATE(2030)).toEqual(new Date(2030, 11, 31));
		expect(ageValid(new Date(2019, 0, 1), 2030)).toBe(true);
		expect(ageValid(new Date(Date.UTC(2019, 0, 1)), 2030)).toBe(true);
		expect(ageValid(new Date(2018, 11, 31), 2030)).toBe(false);
		expect(ageValid(new Date(Number.NaN), 2030)).toBe(false);
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 30 }), (length) => {
				const name = 'A'.repeat(length);
				expect(firstNameValid(name)).toBe(length >= 2 && length <= 20);
				expect(lastNameValid(name)).toBe(length >= 2 && length <= 25);
			}),
			{
				seed: 20261210,
				numRuns: 32,
				examples: [[1], [2], [20], [21], [25], [26]],
			},
		);
	});

	it.each([
		[
			{
				firstName: 'Ada',
				lastName: 'Lovelace',
				dateOfBirth: new Date(2000, 0, 1),
			},
			'invalid_age',
		],
		[
			{
				firstName: 'A',
				lastName: 'Lovelace',
				dateOfBirth: new Date(2018, 0, 1),
			},
			'invalid_firstname',
		],
		[
			{
				firstName: 'Ada',
				lastName: 'L',
				dateOfBirth: new Date(2018, 0, 1),
			},
			'invalid_lastname',
		],
	] as const)('rejects invalid child data with %s', (input, code) => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 7, 1));
		let thrown: unknown;

		try {
			validateChild(input as Child);
		} catch (error) {
			thrown = error;
		}

		expect(thrown).toMatchObject({ code });
	});
});
