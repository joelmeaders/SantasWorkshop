import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { mockUsers } from '../../../../../../test-helpers/mock-data';
import { ProfilePage } from './profile.page';
import { ProfilePageService } from './profile.page.service';

it('follows the latest profile and sends each change to the corresponding account operation', async () => {
	const userProfile$ = new BehaviorSubject(mockUsers().user1);
	const service = {
		userProfile$,
		updatePublicProfile: vi.fn(),
		changeEmailAddress: vi.fn(),
		changePassword: vi.fn(),
	};
	TestBed.configureTestingModule({
		providers: [
			ProfilePage,
			{ provide: ProfilePageService, useValue: service },
		],
	});
	const profile = TestBed.inject(ProfilePage);
	expect(profile.userProfile()).toMatchObject({
		firstName: 'Jesse',
		lastName: 'Doe',
	});
	userProfile$.next({
		...userProfile$.value,
		firstName: 'Another',
		lastName: 'Family',
	});
	expect(profile.userProfile()).toMatchObject({
		firstName: 'Another',
		lastName: 'Family',
	});

	await profile.updateProfile();
	expect(service.updatePublicProfile).toHaveBeenCalledOnce();
	await profile.changeEmailAddress();
	expect(service.changeEmailAddress).toHaveBeenCalledOnce();
	await profile.changePassword();
	expect(service.changePassword).toHaveBeenCalledOnce();
});
