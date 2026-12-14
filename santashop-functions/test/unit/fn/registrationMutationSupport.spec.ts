import { requireObject, requireMutationId } from '../../../src/utility/callable-validation';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ToyType } from '@santashop/models';
import {
	canonicalizeChild,
	getStoredMutationResult,
	requireEnabledCurrentSlot,
	requireOpenPreRegistration,
} from '../../../src/fn/registrationMutationSupport';
import { PROGRAM_YEAR } from '../../../src/utility/runtime-config';

describe('registration mutation support', () => {
	it('rejects malformed request envelopes and mutation IDs', () => {
		expect(() => requireObject([], [])).toThrow(
			/Request data must be an object/,
		);
		expect(() => requireMutationId('short')).toThrow(
			/Mutation ID must contain/,
		);
		expect(() => requireOpenPreRegistration(undefined)).toThrow(
			/Pre-registration is currently unavailable/,
		);
	});

	it('rejects a reused mutation ID for a different operation', () => {
		expect(() =>
			getStoredMutationResult(
				{
					operation: 'saveDraftChild',
					result: true,
					completedOn: new Date(),
				},
				'undoRegistration',
			),
		).toThrow(/already used for a different operation/);
	});

	it('canonicalizes eligible children and rejects incompatible ages and toys', () => {
		const groups = ['0-2', '3-5', '6-8', '9-11'];
		fc.assert(
			fc.property(
				fc.integer({ min: -1, max: 13 }),
				fc.constantFrom('01-01', '06-10', '12-31'),
				(age, birthday) => {
					const date = `${PROGRAM_YEAR - age}-${birthday}`;
					const birthDate = new Date(date + 'T00:00:00.000Z');
					const eventDate = new Date(date + 'T07:00:00.000Z');
					const data = {
						id: 2,
						firstName: ' Noelle ',
						lastName: ' Elf ',
						dateOfBirth: date,
						toyType: age < 3 ? ToyType.infant : ToyType.girl,
					};
					if (age < 0 || age >= 12) {
						expect(() => canonicalizeChild(data)).toThrow(
							/eligible age range/,
						);
						return;
					}
					for (const dateOfBirth of [
						date,
						eventDate,
						{ toDate: () => eventDate },
					]) {
						expect(
							canonicalizeChild({ ...data, dateOfBirth }),
						).toMatchObject({
							id: 2,
							firstName: 'Noelle',
							lastName: 'Elf',
							dateOfBirth: birthDate,
							ageGroup: groups[Math.floor(age / 3)],
							toyType: data.toyType,
						});
					}
					expect(() =>
						canonicalizeChild({
							...data,
							toyType: age < 3 ? ToyType.girl : ToyType.infant,
						}),
					).toThrow(/infant toy type/i);
				},
			),
			{
				seed: 20261210,
				numRuns: 60,
				examples: [
					[0, '12-31'],
					[1, '06-10'],
					[5, '06-10'],
					[11, '01-01'],
					[12, '12-31'],
				],
			},
		);
	});

	it('rejects an overflowing date-only birth date', () => {
		expect(() =>
			canonicalizeChild({
				id: 9,
				firstName: 'Invalid',
				lastName: 'Date',
				dateOfBirth: `${PROGRAM_YEAR}-02-30`,
				toyType: ToyType.girl,
			}),
		).toThrow(/valid date/);
	});

	it('requires a current enabled appointment slot', () => {
		expect(() =>
			requireEnabledCurrentSlot(
				undefined,
				'slot',
				new Date('2025-12-01'),
			),
		).toThrow(/no longer exists/);
		expect(() =>
			requireEnabledCurrentSlot(
				{ id: 'slot', programYear: 2020, enabled: false } as never,
				'slot',
				new Date('2025-12-01'),
			),
		).toThrow(/no longer available/);
		expect(() =>
			requireEnabledCurrentSlot(
				{ id: 'slot', programYear: 2025, enabled: true } as never,
				'slot',
			),
		).toThrow(/no longer available/);
	});
});
