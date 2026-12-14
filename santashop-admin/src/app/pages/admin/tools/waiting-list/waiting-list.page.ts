import { ChangeDetectionStrategy, Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { IonButton, IonContent, IonSpinner } from '@ionic/angular/standalone';
import { ScrollRegionDirective } from '@santashop/core/admin';
import type { StartWaitingListCampaignRequest, WaitingListCampaign, WaitingListCampaignPreview } from '@santashop/models';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { StatusPoller } from '../../../../shared/helpers/status-poller';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { WaitingListCampaignService } from './waiting-list-campaign.service';
import { WaitingListEmailPreviewComponent } from './waiting-list-email-preview.component';

const active = ({ status }: WaitingListCampaign): boolean => status === 'queued' || status === 'running';

@Component({
	selector: 'admin-waiting-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ScrollRegionDirective, WaitingListEmailPreviewComponent, IonButton, IonContent, IonSpinner, AdminTextPipe, HeaderComponent],
	templateUrl: './waiting-list.page.html',
	styleUrls: ['./waiting-list.page.scss'],
})
export class WaitingListPage implements OnInit {
	private readonly service = inject(WaitingListCampaignService);
	private readonly content = viewChild(IonContent);
	private startRequest?: StartWaitingListCampaignRequest;
	public readonly preview = signal<WaitingListCampaignPreview | undefined>(undefined);
	public readonly campaigns = signal<WaitingListCampaign[]>([]);
	public readonly selected = signal<WaitingListCampaign | undefined>(undefined);
	public readonly loading = signal(false);
	public readonly busy = signal(false);
	public readonly error = signal('');
	public readonly confirmed = signal(false);
	private readonly poller = new StatusPoller<WaitingListCampaign>(
		5000, (id) => this.service.read(id),
		(campaign) => {
			this.selected.set(campaign);
			return active(campaign);
		},
		() => this.error.set('Campaign status could not be loaded. Reload to check progress.'),
	);

	public ngOnInit(): void {
		void this.reload();
	}

	public async reload(): Promise<void> {
		if (this.loading() || this.busy()) return;
		this.loading.set(true);
		this.error.set('');
		this.confirmed.set(false);
		this.startRequest = undefined;
		try {
			const [preview, campaigns] = await Promise.all([this.service.preview(), this.service.list()]);
			this.preview.set(preview);
			this.campaigns.set(campaigns);
			const current = campaigns.find((campaign) => campaign.status !== 'completed');
			if (current) this.select(current, false);
		} catch {
			this.error.set('Waiting list could not be loaded. Try again.');
		} finally {
			this.loading.set(false);
		}
	}

	public async send(): Promise<void> {
		const preview = this.preview();
		if (!preview?.canSend || !this.confirmed() || this.busy()) return;
		const en = preview.emails.find((email) => email.language === 'en');
		const es = preview.emails.find((email) => email.language === 'es');
		if (!en || !es) return;
		const request = this.startRequest ?? {
			mutationId: crypto.randomUUID(),
			revisions: {
				en: { templateKey: en.templateKey, revisionId: en.revisionId },
				es: { templateKey: es.templateKey, revisionId: es.revisionId },
			},
		};
		this.startRequest = request;
		await this.run(async () => {
			const campaign = await this.service.start(request);
			this.confirmed.set(false);
			return campaign;
		}, 'The campaign could not start. Check its status before sending again.');
	}

	public async resume(): Promise<void> {
		const campaign = this.selected();
		if (!campaign || this.busy()) return;
		await this.run(() => this.service.resume(campaign.id),
			'The campaign could not resume. Check email settings and try again.');
	}

	private async run(submit: () => Promise<WaitingListCampaign>, message: string): Promise<void> {
		this.busy.set(true);
		this.error.set('');
		try {
			this.select(await submit());
		} catch {
			this.error.set(message);
		} finally {
			this.busy.set(false);
		}
	}

	public select(campaign: WaitingListCampaign, scroll = true): void {
		this.selected.set(campaign);
		if (scroll) void this.content()?.scrollToTop(200);
		if (active(campaign)) void this.poller.start(campaign.id, false);
		else this.poller.stop();
	}

	public canResume({ status, updatedAt }: WaitingListCampaign): boolean {
		return status === 'paused' || status === 'failed' ||
			(status !== 'completed' && Date.now() - Date.parse(updatedAt) > 10 * 60_000);
	}
}
