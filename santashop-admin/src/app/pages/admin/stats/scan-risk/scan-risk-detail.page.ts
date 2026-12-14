import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import {
	IonButton, IonContent, IonItem, IonLabel, IonList, IonSpinner,
} from '@ionic/angular/standalone';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { combineLatest } from 'rxjs';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { RefreshableReport } from '../../../../shared/helpers/refreshable-read';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';

@Component({
	selector: 'admin-scan-risk-detail',
	templateUrl: './scan-risk-detail.page.html',
	styleUrls: ['./scan-risk.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminDatePipe, HeaderComponent, IonButton, IonContent, IonItem,
		IonLabel, IonList, IonSpinner,
	],
})
export class ScanRiskDetailPage extends RefreshableReport {
	private readonly service = inject(ScanRiskService);
	private readonly programYear = inject(PROGRAM_YEAR);

	public readonly state = this.loadOn(
		combineLatest([inject(ActivatedRoute).paramMap, this.refreshRequests]),
		([params]) => {
			const uid = params.get('uid') ?? '';
			return combineLatest({
				checkIn: this.service.checkIn(uid),
				attempts: this.service.attempts(this.programYear, uid),
			});
		},
	);
}
