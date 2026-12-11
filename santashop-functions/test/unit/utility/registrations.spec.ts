import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	calculateRegistrationStats,
	isPartialRegistrationComplete,
	isRegistrationComplete,
} from '../../../src/utility/registrations';
import { AgeGroup, ToyType } from '@santashop/models';
import { createRegistration } from '../../fixtures/factories';

describe('registrations utility', () => {
	it('requires exactly the complete or partial registration fields', () => {
		const fields = [
			'uid',
			'emailAddress',
			'firstName',
			'lastName',
			'qrcode',
			'dateTimeSlot',
			'children',
			'zipCode',
		] as const;
		fc.assert(
			fc.property(fc.subarray([...fields]), (missing) => {
				const registration = createRegistration();
				for (const field of missing)
					Object.assign(registration, {
						[field]: field === 'children' ? [] : undefined,
					});
				expect(isRegistrationComplete(registration)).toBe(
					missing.length === 0,
				);
				expect(isPartialRegistrationComplete(registration)).toBe(
					!missing.some((field) =>
						['uid', 'qrcode', 'children', 'zipCode'].includes(
							field,
						),
					),
				);
			}),
			{
				seed: 20261210,
				numRuns: 100,
				examples: [
					[[]],
					[['dateTimeSlot']],
					[['children']],
					[['firstName', 'lastName', 'emailAddress', 'dateTimeSlot']],
				],
			},
		);
	});

	it('calculates registration stats from the children collection', () => {
		const registration = createRegistration({
			qrcode: 'onsite',
			children: [
				{
					id: 1,
					firstName: 'Pepper',
					lastName: 'Elf',
					dateOfBirth: new Date('2024-01-10T00:00:00.000Z'),
					ageGroup: AgeGroup.age02,
					toyType: ToyType.infant,
					programYearAdded: 2025,
					enabled: true,
				},
				{
					id: 2,
					firstName: 'Jovie',
					lastName: 'Elf',
					dateOfBirth: new Date('2017-01-10T00:00:00.000Z'),
					ageGroup: AgeGroup.age68,
					toyType: ToyType.girl,
					programYearAdded: 2025,
					enabled: true,
				},
			],
		});

		const stats = calculateRegistrationStats(registration, true);

		expect(stats).toEqual({
			preregistered: false,
			children: 2,
			ageGroup02: 1,
			ageGroup35: 0,
			ageGroup68: 1,
			ageGroup911: 0,
			toyTypeInfant: 1,
			toyTypeBoy: 0,
			toyTypeGirl: 1,
			modifiedAtCheckIn: true,
			zipCode: '80205',
		});
	});
});
