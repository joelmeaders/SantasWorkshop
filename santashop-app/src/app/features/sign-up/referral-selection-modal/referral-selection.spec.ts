import { ModalController } from '@santashop/core/ui';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { createModalControllerMock } from '../../../../test-helpers';
import { ReferralSelection } from './referral-selection';

describe('ReferralSelection', () => {
	let selection: ReferralSelection;

	let modalController: Mocked<ModalController>;

	beforeEach(() => {
		modalController = createModalControllerMock();
		TestBed.configureTestingModule({
			providers: [
				ReferralSelection,
				{ provide: ModalController, useValue: modalController },
			],
		});
		selection = TestBed.inject(ReferralSelection);
	});

	it('trims Other referrals and accepts only lengths 3 through 20', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 0, max: 25 }),
				fc.integer({ min: 0, max: 4 }),
				async (length, padding) => {
					modalController.dismiss.mockClear();
					const answer = 'a'.repeat(length);
					selection.setChoice('Other');
					selection.otherForm.controls.other.setValue(
						' '.repeat(padding) + answer + ' '.repeat(padding),
					);
					await selection.save();
					if (length >= 3 && length <= 20)
						expect(
							modalController.dismiss,
						).toHaveBeenCalledExactlyOnceWith(
							'Other:' + answer,
							'confirm',
						);
					else expect(modalController.dismiss).not.toHaveBeenCalled();
				},
			),
			{
				seed: 20261210,
				numRuns: 40,
				examples: [
					[2, 0],
					[3, 2],
					[20, 2],
					[21, 0],
				],
			},
		);
	});

	it('returns to the list when reset is selected', () => {
		selection.setChoice('Other');
		selection.otherForm.controls.other.setValue('Neighbor');

		selection.setChoice();

		expect(selection.selectedReferral()).toBeUndefined();
		expect(selection.otherForm.controls.other.value).toBe('');
	});

	it('treats an empty current value as no selection', () => {
		selection.load('Other:Library');
		expect(selection.selectedReferral()).toBe('Other');
		expect(selection.otherForm.controls.other.value).toBe('Library');
		selection.load('');

		expect(selection.selectedReferral()).toBeUndefined();
	});

	it('filters both referral groups by a trimmed case-insensitive search and resets on selection', async () => {
		const { common, alphabetical } = selection.referralGroups();
		const choices = [...common, ...alphabetical];
		expect(choices).not.toContain('----------');
		fc.assert(
			fc.property(
				fc.constantFrom(...choices),
				fc.integer({ min: 1, max: 6 }),
				(choice, length) => {
					const term = choice.slice(0, length).toLowerCase().trim();
					selection.filter(' ' + term + ' ');
					const matches = (name: string): boolean =>
						name.toLowerCase().includes(term);
					expect(selection.referralGroups()).toEqual({
						common: common.filter(matches),
						alphabetical: alphabetical.filter(matches),
					});
					selection.setChoice(choice);
					expect(selection.referralGroups()).toEqual({
						common,
						alphabetical,
					});
				},
			),
			{ seed: 20261213, numRuns: 20 },
		);
		selection.setChoice('Whiz Kids');
		await selection.save();
		expect(modalController.dismiss).toHaveBeenCalledWith(
			'Whiz Kids',
			'confirm',
		);
	});
});
