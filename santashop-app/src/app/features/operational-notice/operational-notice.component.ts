import { NoticeAccount } from './notice-account';
import { input, ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { SubmitOnEnterDirective } from '@santashop/core/customer';
import { CredentialFieldsComponent } from '../../shared/credential-fields.component';
import { SocialLinksComponent } from '../../shared/social-links.component';
import { WaitingListComponent } from '../waiting-list/waiting-list.component';

const notices = {
	maintenance: { image: 'maintenance', title: 'MAINTENANCE.1', messages: ['MAINTENANCE.2', 'MAINTENANCE.3'] },
	weather: { image: 'bad-weather', title: 'REG_CLOSED.1', messages: ['BAD_WEATHER.1', 'BAD_WEATHER.2'] },
	'registration-closed': { image: 'registration-closed', title: 'REG_CLOSED.1', messages: ['REG_CLOSED.4'] },
};
export type OperationalNoticeMode = keyof typeof notices;

@Component({
	providers: [NoticeAccount],
	selector: 'app-operational-notice',
	templateUrl: './operational-notice.component.html',
	styleUrls: ['./operational-notice.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		SocialLinksComponent, TranslateModule, ReactiveFormsModule,
		CredentialFieldsComponent, WaitingListComponent, SubmitOnEnterDirective,
	],
})
export class OperationalNoticeComponent {
	public readonly mode = input.required<OperationalNoticeMode>();
	protected readonly notice = computed(() => notices[this.mode()]);
	protected readonly account = inject(NoticeAccount);
	protected readonly showSignIn = signal(false);
}
