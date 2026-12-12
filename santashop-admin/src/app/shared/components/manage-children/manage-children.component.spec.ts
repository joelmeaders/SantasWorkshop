import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AlertController } from '@ionic/angular/standalone';
import type { Child } from '@santashop/models';
import { ManageChildrenComponent } from './manage-children.component';
import {
	provideModalControllerMock,
	provideAlertControllerMock,
} from '../../../../test-helpers';

describe('ManageChildrenComponent', () => {
	let component: ManageChildrenComponent;
	let fixture: ComponentFixture<ManageChildrenComponent>;

	beforeEach(async () => {
		TestBed.configureTestingModule({
			imports: [ManageChildrenComponent],
			providers: [
				provideModalControllerMock(),
				provideAlertControllerMock(),
			],
		}).compileComponents();

		fixture = TestBed.createComponent(ManageChildrenComponent);
		component = fixture.componentInstance;
		await fixture.whenStable();
	});

	it('renders a child when a legacy fixture has no birth date', () => {
		fixture.componentRef.setInput('children', [
			{ id: 1, firstName: 'Ava', lastName: 'Evergreen' } as Child,
		]);

		expect(() => fixture.detectChanges()).not.toThrow();
		expect(fixture.nativeElement.textContent).toContain('Ava Evergreen');
	});

	it('confirms removal only for an existing child', async () => {
		fixture.componentRef.setInput('children', [
			{ id: 5, firstName: 'Holly', lastName: 'Jolly' } as Child,
		]);
		const alert = TestBed.inject(
			AlertController,
		) as Mocked<AlertController>;
		const removed = vi.fn();
		component.removedChild.subscribe(removed);
		alert.create.mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'confirm' }),
		} as unknown as HTMLIonAlertElement);
		await component.removeChild(5);
		await component.removeChild(99);
		expect(removed).toHaveBeenCalledWith(5);
		expect(alert.create).toHaveBeenCalledOnce();
	});
});
