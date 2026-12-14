import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '@santashop/core/admin/firestore';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AdminSessionComponent } from './admin-session.component';
import { CheckInContextService } from './shared/services/check-in-context.service';

describe('AdminSessionComponent', () => {
	it.each([null, { uid: 'staff-b' }])(
		'ends the protected session on identity change to %j',
		async (nextUser) => {
			const currentUser$ = new BehaviorSubject<{ uid: string } | null>({
				uid: 'staff-a',
			});
			const navigate = vi.fn();
			TestBed.configureTestingModule({
				providers: [
					{ provide: AuthService, useValue: { currentUser$ } },
					{ provide: Router, useValue: { navigateByUrl: navigate } },
				],
			}).overrideComponent(AdminSessionComponent, {
				set: { template: '', imports: [] },
			});
			const fixture = TestBed.createComponent(AdminSessionComponent);
			const oldContext = fixture.componentRef.injector.get(
				CheckInContextService,
			);
			oldContext.setCheckIn(2, 'old-code');
			currentUser$.next({ uid: 'staff-a' });
			expect(fixture.componentInstance.sessionActive()).toBe(true);
			currentUser$.next(nextUser);
			expect(fixture.componentInstance.sessionActive()).toBe(false);
			expect(navigate).toHaveBeenCalledWith('/', { replaceUrl: true });

			expect(await firstValueFrom(oldContext.checkin$)).toBeUndefined();
			fixture.destroy();

			currentUser$.next({ uid: 'staff-b' });
			const nextFixture = TestBed.createComponent(AdminSessionComponent);
			const nextContext = nextFixture.componentRef.injector.get(
				CheckInContextService,
			);
			oldContext.setCheckIn(2, 'late-old-code');
			expect(await firstValueFrom(nextContext.checkin$)).toBeUndefined();
			expect(nextFixture.componentInstance.sessionActive()).toBe(true);
		},
	);
});
