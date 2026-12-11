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

	it('counts every child in the correct age and toy buckets', () => {
		const groups = [AgeGroup.age35, AgeGroup.age68, AgeGroup.age911];
		const categories = [
			{ ageGroup: AgeGroup.age02, toyType: ToyType.infant },
			...groups.flatMap((ageGroup) =>
				[ToyType.boy, ToyType.girl].map((toyType) => ({
					ageGroup,
					toyType,
				})),
			),
		];
		fc.assert(
			fc.property(
				fc.array(fc.integer({ min: 0, max: 2 }), {
					minLength: 7,
					maxLength: 7,
				}),
				fc.boolean(),
				fc.boolean(),
				(counts, onsite, edited) => {
					const [
						infants,
						boys35,
						girls35,
						boys68,
						girls68,
						boys911,
						girls911,
					] = counts;
					const child = createRegistration().children![0];
					const roster = categories.flatMap((category, index) =>
						Array.from({ length: counts[index] }, () => ({
							...child,
							...category,
						})),
					);
					const registration = createRegistration({
						qrcode: onsite ? 'onsite' : 'ABCD2345',
						children: roster.map((entry, id) => ({ ...entry, id })),
					});
					expect(
						calculateRegistrationStats(registration, edited),
					).toEqual({
						preregistered: !onsite,
						children: roster.length,
						ageGroup02: infants,
						ageGroup35: boys35 + girls35,
						ageGroup68: boys68 + girls68,
						ageGroup911: boys911 + girls911,
						toyTypeInfant: infants,
						toyTypeBoy: boys35 + boys68 + boys911,
						toyTypeGirl: girls35 + girls68 + girls911,
						modifiedAtCheckIn: edited,
						zipCode: '80205',
					});
				},
			),
			{
				seed: 20261211,
				numRuns: 50,
				examples: [
					[[1, 0, 0, 0, 1, 0, 0], true, true],
					[[0, 0, 0, 0, 0, 0, 0], false, false],
					[[1, 1, 1, 1, 1, 1, 1], false, true],
				],
			},
		);
	});
});
