import { currentDeliveryTemplateKeys, deliveryProfileLabels } from './email-template-status';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { EmailTemplateSummary } from '@santashop/models';
import { EmailTemplateService } from './email-template.service';

@Injectable()
export class TemplateLibrary {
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

	public async load(): Promise<void> {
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
