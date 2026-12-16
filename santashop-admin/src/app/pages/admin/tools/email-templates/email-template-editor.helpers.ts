import {
	getTemplateValue, interpolateTemplate, setTemplateValue, templateFieldNames, templateSamples,
	type EmailTemplateFieldDefinition,
} from '@santashop/models';

export function validateHandlebarsSyntax(content: string): void {
	templateFieldNames([content], 'strict');
}

export function extractHandlebarsFieldNames(html: string): string[] {
	return templateFieldNames([html], 'draft');
}

const toSampleLabel = (fieldName: string): string => {
	const tail = fieldName.split('.').at(-1) ?? fieldName;
	return tail
		.replace(/([A-Z])/g, ' $1')
		.replace(/^./, (value) => value.toUpperCase())
		.trim();
};

const valueToString = (value: unknown): string => String(value ?? '');

const escapeHtml = (value: unknown): string =>
	valueToString(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#x27;')
		.replaceAll('`', '&#x60;')
		.replaceAll('=', '&#x3D;');

export const mergeTemplateFieldDefinitions = (
	html: string,
	subjectPart: string,
	existing: EmailTemplateFieldDefinition[],
): EmailTemplateFieldDefinition[] => {
	const byName = new Map(existing.map((field) => [field.name, field]));
	const detectedFieldNames = extractHandlebarsFieldNames(
		[html, subjectPart].join('\n'),
	);

	return detectedFieldNames.map((name) => {
		const current = byName.get(name);
		return {
			name,
			mapping: current?.mapping ?? name,
			sampleValue:
				current?.sampleValue ??
				(name === 'qrCodeUrl'
					? 'https://example.com/qr-code.png'
					: `Sample ${toSampleLabel(name)}`),
			...(current?.description
				? { description: current.description }
				: {}),
		};
	});
};

export const renderEmailTemplatePreview = (
	html: string,
	fields: EmailTemplateFieldDefinition[],
): string => {
	try {
		if (!html.trim()) {
			return '';
		}

		const sampleData: Record<string, unknown> = {};
		validateHandlebarsSyntax(html);
		const source = templateSamples(fields);
		for (const { name, mapping, sampleValue } of fields) {
			const value = getTemplateValue(source, mapping.trim() || name);
			setTemplateValue(sampleData, name, typeof value === 'string' ? value : sampleValue);
		}
		return interpolateTemplate(html, sampleData, valueToString);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return `<html><body><pre>${escapeHtml(message)}</pre></body></html>`;
	}
};
