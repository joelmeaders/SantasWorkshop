import { ReferralChoice } from './referral-choice';
import { FieldDirective } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';

@Component({
	providers: [ReferralChoice],
	selector: 'admin-referral-modal',
	templateUrl: './referral-modal.component.html',
	styleUrls: ['./referral-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		FieldDirective,
	],
})
export class ReferralModalComponent {
	protected readonly choice = inject(ReferralChoice);
}
