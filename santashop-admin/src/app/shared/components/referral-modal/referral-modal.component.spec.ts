import fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { ReferralModalComponent } from './referral-modal.component';
import { provideModalControllerMock } from '../../../../test-helpers';

describe('ReferralModalComponent', () => {
	let component: ReferralModalComponent;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [ReferralModalComponent, provideModalControllerMock()],
		});

		component = TestBed.inject(ReferralModalComponent);
	});

	it('matches referrals case-insensitively and restores all choices for an empty query', () => {
		expect(component.allReferrals).toEqual(
			expect.arrayContaining([
				'Denver Human Services DHS',
				'Denver Health',
				'Whiz Kids',
			]),
		);
		fc.assert(
			fc.property(
				fc.constantFrom(...component.allReferrals, '', 'xyz123'),
				fc.boolean(),
				(name, useLowerCase) => {
					const query = useLowerCase ? name.toLowerCase() : name;
					component.filter({ detail: { value: query } });
					expect(component.referrals()).toEqual(
						component.allReferrals.filter((referral) =>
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

		await component.setValue('SNAP');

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
					await component.setValue('Other');
					expect(modal.dismiss).not.toHaveBeenCalled();
					component.otherName.set(
						' '.repeat(padding) + name + ' '.repeat(padding),
					);
					await component.saveOther();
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
		await component.setValue('Other');
		component.otherName.set('Hosted QA');
		await component.dismiss();
		expect(modal.dismiss).toHaveBeenCalledWith();
	});
});
