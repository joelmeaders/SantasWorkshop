import {
	createComponentWithoutTemplate,
	type ComponentInputs,
} from '../../../../../../test-helpers/vitest';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AlertController, ModalController } from '@ionic/angular/standalone';
import type { Child } from '@santashop/models';
import { ManageChildrenComponent } from './manage-children.component';
import {
	provideModalControllerMock,
	provideAlertControllerMock,
} from '../../../../test-helpers';

describe('ManageChildrenComponent', () => {
	let component: ManageChildrenComponent;
	let fixture: ComponentInputs<ManageChildrenComponent>;

	beforeEach(() => {
		TestBed.configureTestingModule({
			providers: [
				provideModalControllerMock(),
				provideAlertControllerMock(),
			],
		});

		fixture = createComponentWithoutTemplate(ManageChildrenComponent);
		component = fixture.instance;
	});

	it('drops a child returned by an editor opened for an earlier family', async () => {
		const added = vi.fn();
		component.adddedChild.subscribe(added);
		const child = { id: 3, firstName: 'First' } as Child;
		vi.mocked(TestBed.inject(ModalController).create, { partial: true }).mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'add', data: child }),
		});
		const pending = component.addEditChild();
		fixture.setInput('children', [{ id: 1, firstName: 'Next' } as Child]);
		await pending;
		expect(added).not.toHaveBeenCalled();
	});

	it('routes accepted changes to the matching child operation and ignores cancellations', async () => {
		const added = vi.fn(),
			edited = vi.fn();
		component.adddedChild.subscribe(added);
		component.editedChild.subscribe(edited);
		const create = vi.mocked(TestBed.inject(ModalController).create, {
			partial: true,
		});
		const child: Child = {
			id: 5,
			firstName: 'Holly',
			lastName: 'Jolly',
			dateOfBirth: new Date(2019, 2, 4),
			enabled: true,
		};
		for (const role of ['cancelled', 'add', 'edit']) {
			create.mockResolvedValueOnce({
				present: vi.fn(),
				onDidDismiss: vi.fn().mockResolvedValue({ role, data: child }),
			});
			await component.addEditChild(role === 'add' ? undefined : child);
		}
		expect(added).toHaveBeenCalledExactlyOnceWith(child);
		expect(edited).toHaveBeenCalledExactlyOnceWith(child);
	});
	it.each(['backdrop', 'cancel', undefined])('requires explicit confirmation to remove a child (%s)', async (role) => {
		fixture.setInput('children', [{ id: 0, firstName: 'Alex', lastName: 'Tester' } as Child]);
		const removed = vi.fn();
		component.removedChild.subscribe(removed);
		vi.mocked(TestBed.inject(AlertController).create, { partial: true }).mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role }),
		});
		await component.removeChild(0);
		expect(removed).not.toHaveBeenCalled();
	});

	it('confirms removal only for an existing child', async () => {
		fixture.setInput('children', [
			{ id: 5, firstName: 'Holly', lastName: 'Jolly' } as Child,
		]);
		const alert = TestBed.inject(
			AlertController,
		) as Mocked<AlertController>;
		const removed = vi.fn();
		component.removedChild.subscribe(removed);
		vi.mocked(alert.create, { partial: true }).mockResolvedValue({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'confirm' }),
		});
		await component.removeChild(5);
		await component.removeChild(99);
		expect(removed).toHaveBeenCalledWith(5);
		expect(alert.create).toHaveBeenCalledOnce();
	});
});
