import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
	IonBadge, IonButton, IonContent, IonItem, IonLabel, IonList, IonSpinner,
} from '@ionic/angular/standalone';
import { PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import { map } from 'rxjs';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { RefreshableReport } from '../../../../shared/helpers/refreshable-read';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ScanRiskService } from '../../../../shared/services/scan-risk.service';

@Component({
	selector: 'admin-scan-risk',
	templateUrl: './scan-risk.page.html',
	styleUrls: ['./scan-risk.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminDatePipe, HeaderComponent, IonButton, IonContent, IonItem,
		IonLabel, IonList, IonSpinner, IonBadge, RouterLink,
	],
})
export class ScanRiskPage extends RefreshableReport {
	private readonly service = inject(ScanRiskService);
	private readonly programYear = inject(PROGRAM_YEAR);
	private pageSize = 20;

	public readonly state = this.load(() => {
		const limit = this.pageSize;
		return this.service.summaries(this.programYear, limit + 1).pipe(
			map((rows) => ({ summaries: rows.slice(0, limit), hasMore: rows.length > limit })),
		);
	});

	public loadMore(): void {
		this.pageSize += 20;
		this.refresh();
	}
}
