import { computed, inject, signal } from '@angular/core';
import type { StartWaitingListCampaignRequest, WaitingListCampaign, WaitingListCampaignPreview } from '@santashop/models';
import { StatusPoller } from '../../../../shared/helpers/status-poller';
import { WaitingListCampaignService } from './waiting-list-campaign.service';

const active = ({ status }: WaitingListCampaign): boolean => status === 'queued' || status === 'running';

export class WaitingListDispatch {
	constructor(private readonly showSelection: () => void) {}

	private readonly service = inject(WaitingListCampaignService);
	private startRequest?: StartWaitingListCampaignRequest;
	public readonly preview = signal<WaitingListCampaignPreview | undefined>(undefined);
	public readonly campaigns = signal<WaitingListCampaign[]>([]);
	public readonly selected = signal<WaitingListCampaign | undefined>(undefined);
	public readonly loading = signal(false);
	public readonly busy = signal(false);
	public readonly error = signal('');
	public readonly confirmed = signal(false);
	public readonly locked = computed(() => this.loading() || this.busy());
	private readonly revisions = computed(() => {
		const preview = this.preview();
		if (!preview?.canSend) return undefined;
		const en = preview.emails.find(email => email.language === 'en');
		const es = preview.emails.find(email => email.language === 'es');
		return en && es && {
			en: { templateKey: en.templateKey, revisionId: en.revisionId },
			es: { templateKey: es.templateKey, revisionId: es.revisionId },
		};
	});
	public readonly canSend = computed(() => !this.locked() && this.confirmed() && !!this.revisions());
	private readonly poller = new StatusPoller<WaitingListCampaign>(
		5000, (id) => this.service.read(id),
		(campaign) => {
			this.selected.set(campaign);
			return active(campaign);
		},
		() => this.error.set('Campaign status could not be loaded. Reload to check progress.'),
	);

	public async reload(): Promise<void> {
		if (this.locked()) return;
		this.loading.set(true);
		this.preview.set(undefined);
		this.error.set('');
		this.confirmed.set(false);
		this.startRequest = undefined;
		try {
			const [preview, campaigns] = await Promise.all([this.service.preview(), this.service.list()]);
			this.preview.set(preview);
			this.campaigns.set(campaigns);
			const current = campaigns.find(campaign => campaign.status !== 'completed')
				?? campaigns.find(campaign => campaign.id === this.selected()?.id);
			this.select(current, false);
		} catch {
			this.error.set('Waiting list could not be loaded. Try again.');
		} finally {
			this.loading.set(false);
		}
	}

	public async send(): Promise<void> {
		const revisions = this.revisions();
		if (!revisions || !this.canSend()) return;
		const request = this.startRequest ??= { mutationId: crypto.randomUUID(), revisions };
		await this.run(async () => {
			const campaign = await this.service.start(request);
			this.confirmed.set(false);
			return campaign;
		}, 'The campaign could not start. Check its status before sending again.');
	}

	public async resume(): Promise<void> {
		const campaign = this.selected();
		if (!campaign || this.locked() || !this.canResume(campaign)) return;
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

	public select(campaign: WaitingListCampaign | undefined, scroll = true): void {
		this.selected.set(campaign);
		if (scroll) this.showSelection();
		if (campaign && active(campaign)) void this.poller.start(campaign.id, false);
		else this.poller.stop();
	}

	public canResume({ status, updatedAt }: WaitingListCampaign): boolean {
		return status === 'paused' || status === 'failed' ||
			(status !== 'completed' && Date.now() - Date.parse(updatedAt) > 10 * 60_000);
	}
}
