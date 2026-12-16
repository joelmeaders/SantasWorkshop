import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { AuthService, FireRepoLite } from '@santashop/core';
import { CheckIn, COLLECTION_SCHEMA } from '@santashop/models';
import { catchError, defer, distinctUntilChanged, filter, map, of, shareReplay, startWith, switchMap } from 'rxjs';
import { RegistrationSession } from './registration-session';

@Injectable({ providedIn: 'root' })
export class CheckinService {
	private readonly fireRepo = inject(FireRepoLite);
	private readonly authService = inject(AuthService);
	private readonly session = inject(RegistrationSession);
	private readonly translate = inject(TranslateService);

	public readonly hasCheckIn$ = this.session.uid$.pipe(
		switchMap(uid => uid
			? defer(() => this.fireRepo.collection<CheckIn>(COLLECTION_SCHEMA.checkins).read(uid)).pipe(
				map(Boolean), catchError(() => of(false)), startWith(false),
			)
			: of(false)),
		distinctUntilChanged(),
		takeUntilDestroyed(),
		shareReplay(1),
	);

	public readonly checkinAlertSubscription = this.hasCheckIn$.pipe(
		filter(Boolean),
		switchMap(() => this.displayAlert()),
	).subscribe();

	private async displayAlert(): Promise<void> {
		const key = this.session.key;
		await this.session.showNotice(key, {
			header: this.translate.instant('CHECKIN.COMPLETE_TITLE'),
			subHeader: this.translate.instant('CHECKIN.COMPLETE_SUBTITLE'),
			message: this.translate.instant('CHECKIN.COMPLETE_MESSAGE'),
			backdropDismiss: false,
			buttons: [this.translate.instant('CHECKIN.OK')],
		});
		if (this.session.isCurrent(key)) await this.authService.logout(true);
	}
}
