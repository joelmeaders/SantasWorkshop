import { newestPublicationFirst, type EmailTemplateDeliveryProfile, type EmailTemplateSummary } from '@santashop/models';

export const deliveryProfileLabels: Record<EmailTemplateDeliveryProfile, string> = {
	'waiting-list-capacity': 'Waiting list capacity',
	'registration-confirmation': 'Registration confirmation',
	'event-reminder': 'Event reminder',
	'registration-cancellation': 'Registration cancellation',
};

export function currentDeliveryTemplateKeys(templates: EmailTemplateSummary[]): Set<string> {
	const selected = new Set<string>();
	const groups = new Set<string>();
	const published = templates.filter((template) => template.publishedRevisionId).sort(newestPublicationFirst);
	for (const template of published) {
		const group = `${template.deliveryProfile}:${template.language ?? 'en'}`;
		if (groups.has(group)) continue;
		groups.add(group);
		selected.add(template.key);
	}
	return selected;
}
