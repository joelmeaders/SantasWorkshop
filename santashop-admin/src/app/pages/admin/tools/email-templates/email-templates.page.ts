import { currentDeliveryTemplateKeys, deliveryProfileLabels } from './email-template-status';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, computed, inject, signal, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import type { EmailTemplateSummary } from '@santashop/models';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { EmailTemplateService } from './email-template.service';

@Component({
	selector: 'admin-email-templates',
	templateUrl: './email-templates.page.html',
	styleUrls: ['./email-templates.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		HeaderComponent,
	],
})
export class EmailTemplatesPage implements OnInit {
	private readonly emailTemplateService = inject(EmailTemplateService);
	private readonly router = inject(Router);

	public readonly templates = signal<EmailTemplateSummary[]>([]);
	public readonly isLoading = signal(true);
	public readonly currentKeys = computed(() =>
		currentDeliveryTemplateKeys(this.templates()),
	);

	public deliveryStateLabel(template: EmailTemplateSummary): string {
		if (!template.publishedRevisionId) return 'Draft only';
		return this.currentKeys().has(template.key)
			? 'Current delivery'
			: 'Older published';
	}

	public async ngOnInit(): Promise<void> {
		this.isLoading.set(true);
		try {
			this.templates.set(await this.emailTemplateService.listEmailTemplates());
		} finally {
			this.isLoading.set(false);
		}
	}

	public async openTemplate(key: string): Promise<void> {
		await this.router.navigate(['/admin/email-templates', key]);
	}

	public async createTemplate(): Promise<void> {
		await this.router.navigate(['/admin/email-templates/create']);
	}

	public deliveryProfileLabel(template: EmailTemplateSummary): string {
		return deliveryProfileLabels[template.deliveryProfile] ?? deliveryProfileLabels['registration-confirmation'];
	}
}
