import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { createModalControllerMock } from '../../../../test-helpers';
import { ReferralSelectionModalComponent } from './referral-selection-modal.component';

describe('ReferralSelectionModalComponent', () => {
	let component: ReferralSelectionModalComponent;

	let modalController: Mocked<ModalController>;

	beforeEach(() => {
		modalController = createModalControllerMock();
		TestBed.configureTestingModule({
			providers: [
				ReferralSelectionModalComponent,
				{ provide: ModalController, useValue: modalController },
			],
		});
		component = TestBed.inject(ReferralSelectionModalComponent);
	});

	it('trims Other referrals and accepts only lengths 3 through 20', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 0, max: 25 }),
				fc.integer({ min: 0, max: 4 }),
				async (length, padding) => {
					modalController.dismiss.mockClear();
					const answer = 'a'.repeat(length);
					component.setChoice('Other');
					component.otherForm.controls.other.setValue(
						' '.repeat(padding) + answer + ' '.repeat(padding),
					);
					await component.save();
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
		component.setChoice('Other');
		component.otherForm.controls.other.setValue('Neighbor');

		component.setChoice();

		expect(component.selectedReferral()).toBeUndefined();
		expect(component.otherForm.controls.other.value).toBe('');
	});

	it('treats an empty current value as no selection', () => {
		component.currentValue = '';

		expect(component.selectedReferral()).toBeUndefined();
	});

	it('filters both referral groups by a trimmed case-insensitive search and resets on selection', async () => {
		const { common, alphabetical } = component.referralGroups();
		const choices = [...common, ...alphabetical];
		expect(choices).not.toContain('----------');
		fc.assert(
			fc.property(
				fc.constantFrom(...choices),
				fc.integer({ min: 1, max: 6 }),
				(choice, length) => {
					const term = choice.slice(0, length).toLowerCase().trim();
					component.filter(
						new CustomEvent('search', {
							detail: { value: ' ' + term + ' ' },
						}),
					);
					const matches = (name: string): boolean =>
						name.toLowerCase().includes(term);
					expect(component.referralGroups()).toEqual({
						common: common.filter(matches),
						alphabetical: alphabetical.filter(matches),
					});
					component.setChoice(choice);
					expect(component.referralGroups()).toEqual({
						common,
						alphabetical,
					});
				},
			),
			{ seed: 20261213, numRuns: 20 },
		);
		component.setChoice('Whiz Kids');
		await component.save();
		expect(modalController.dismiss).toHaveBeenCalledWith(
			'Whiz Kids',
			'confirm',
		);
	});
});
