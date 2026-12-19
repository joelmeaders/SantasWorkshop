import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { AuthService, FireRepoLite } from '@santashop/core';
import { CheckIn, COLLECTION_SCHEMA } from '@santashop/models';
import { EMPTY, catchError, defer, filter, switchMap, take, tap } from 'rxjs';
import { RegistrationSession } from './registration-session';

@Injectable({ providedIn: 'root' })
export class CheckinService {
	private readonly fireRepo = inject(FireRepoLite);
	private readonly authService = inject(AuthService);
	private readonly session = inject(RegistrationSession);
	private readonly translate = inject(TranslateService);

	public readonly hasCheckIn = toSignal(this.session.hasCheckedIn$.pipe(
		tap(checked => {
			if (checked) void this.displayAlert();
		}),
	), { initialValue: false });

	constructor() {
		// Check the dedicated record once on sign-in. Registration reads detect later check-ins.
		this.session.uid$.pipe(
			switchMap(uid => uid
				? defer(() => this.fireRepo.collection<CheckIn>(COLLECTION_SCHEMA.checkins).read(uid)).pipe(
					take(1), catchError(() => EMPTY),
				)
				: EMPTY),
			filter(Boolean),
			takeUntilDestroyed(),
		).subscribe(() => this.session.confirmCheckIn());
	}

	private async displayAlert(): Promise<void> {
		const key = this.session.identity();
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
