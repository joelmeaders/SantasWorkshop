import { CheckInReview } from './check-in-review';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { ManageChildrenComponent } from '../../../../shared/components/manage-children/manage-children.component';

@Component({
	providers: [CheckInReview],
	selector: 'admin-review',
	templateUrl: './review.page.html',
	styleUrls: ['./review.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, ManageChildrenComponent, RouterLink, AdminDatePipe,
	],
})
export class ReviewPage {
	protected readonly review = inject(CheckInReview);
}
