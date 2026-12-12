import fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { ReferralModalComponent } from './referral-modal.component';
import { provideModalControllerMock } from '../../../../test-helpers';

describe('ReferralModalComponent', () => {
	let component: ReferralModalComponent;
	let fixture: ComponentFixture<ReferralModalComponent>;

	beforeEach(async () => {
		TestBed.configureTestingModule({
			imports: [ReferralModalComponent],
			providers: [provideModalControllerMock()],
		}).compileComponents();

		fixture = TestBed.createComponent(ReferralModalComponent);
		component = fixture.componentInstance;
		await fixture.whenStable();
	});

	it('filters the searchbar input case-insensitively and restores all referrals when blank', async () => {
		expect(component.allReferrals).toEqual(
			expect.arrayContaining([
				'Denver Human Services DHS',
				'Denver Health',
				'Whiz Kids',
			]),
		);
		const searchbar = fixture.nativeElement.querySelector(
			'ion-searchbar',
		) as HTMLElement;
		await fc.assert(
			fc.asyncProperty(
				fc.constantFrom(...component.allReferrals, '', 'xyz123'),
				fc.boolean(),
				async (name, useLowerCase) => {
					const query = useLowerCase ? name.toLowerCase() : name;
					searchbar.dispatchEvent(
						new CustomEvent('ionInput', {
							detail: { value: query },
						}),
					);
					await fixture.whenStable();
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
		await fixture.whenStable();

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
