import { ModalController } from '@santashop/core/ui';
import fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ReferralChoice } from './referral-choice';
import { provideModalControllerMock } from '../../../../test-helpers';

describe('ReferralChoice', () => {
	let choice: ReferralChoice;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [ReferralChoice, provideModalControllerMock()],
		});

		choice = TestBed.inject(ReferralChoice);
	});

	it('matches referrals case-insensitively and restores all choices for an empty query', () => {
		const agencies = choice.referrals();
		expect(agencies).toEqual(
			expect.arrayContaining([
				'Denver Human Services DHS',
				'Denver Health',
				'Whiz Kids',
			]),
		);
		fc.assert(
			fc.property(
				fc.constantFrom(...agencies, '', 'xyz123'),
				fc.boolean(),
				(name, useLowerCase) => {
					const query = useLowerCase ? name.toLowerCase() : name;
					choice.filter(query);
					expect(choice.referrals()).toEqual(
						agencies.filter((referral) =>
							referral
								.toLowerCase()
								.includes(query.toLowerCase()),
						),
					);
				},
			),
			{
				seed: 20261211,
				numRuns: 40,
				examples: [
					['denver', false],
					['Whiz', false],
					['', false],
				],
			},
		);
	});
	it('dismisses a standard choice immediately', async () => {
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;

		await choice.setValue('SNAP');

		expect(modal.dismiss).toHaveBeenCalledWith('SNAP');
	});

	it('saves only explicitly submitted custom referrals of 3 to 20 trimmed characters', async () => {
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		await fc.assert(
			fc.asyncProperty(
				fc
					.integer({ min: 0, max: 24 })
					.map((length) => 'a'.repeat(length)),
				fc.integer({ min: 0, max: 4 }),
				async (name, padding) => {
					modal.dismiss.mockClear();
					await choice.setValue('Other');
					expect(modal.dismiss).not.toHaveBeenCalled();
					choice.otherName.set(
						' '.repeat(padding) + name + ' '.repeat(padding),
					);
					await choice.saveOther();
					if (name.length >= 3 && name.length <= 20) {
						expect(modal.dismiss).toHaveBeenCalledExactlyOnceWith(
							'Other:' + name,
						);
					} else {
						expect(modal.dismiss).not.toHaveBeenCalled();
					}
				},
			),
			{
				seed: 20261211,
				numRuns: 40,
				examples: [
					['', 0],
					['', 2],
					['ab', 0],
					['abc', 0],
					['Hosted QA', 2],
					['a'.repeat(20), 2],
					['a'.repeat(21), 0],
				],
			},
		);
	});
	it('cancels Other without saving the entered referral', async () => {
		const modal = TestBed.inject(
			ModalController,
		) as Mocked<ModalController>;
		await choice.setValue('Other');
		choice.otherName.set('Hosted QA');
		await choice.dismiss();
		expect(modal.dismiss).toHaveBeenCalledWith();
	});
});
