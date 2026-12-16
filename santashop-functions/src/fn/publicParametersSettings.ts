import { parsePublicParameters } from '../models';
import { createFunctionLogger } from '../utility/observability';
import { managedParameter, settingsFromTemplate } from '../utility/public-parameters';
import { ownerSettings } from './ownerSettings';

const log = createFunctionLogger('publicParametersSettings');

function changedPaths(before: unknown, after: unknown, prefix = ''): string[] {
	if (!after || typeof after !== 'object' || Array.isArray(after)) return before === after ? [] : [prefix];
	const previous = before as Record<string, unknown>;
	return Object.entries(after).flatMap(([key, value]) =>
		changedPaths(previous[key], value, prefix ? prefix + '.' + key : key),
	);
}

export const { read: readPublicParametersSettings, publish: publishPublicParametersSettings } = ownerSettings({
	document: 'publicParameters',
	localVersion: (time) => String(time.toMillis()),
	parse: parsePublicParameters,
	fromTemplate: settingsFromTemplate,
	invalidVersion: 'A specific configuration ETag is required.',
	invalidSettings: 'Settings must match the complete public configuration schema.',
	unconfirmed: 'Settings could not be published. Reload to verify the current version before retrying.',
	apply(template, settings, actorUid) {
		const previous = settingsFromTemplate(template);
		managedParameter(template).defaultValue = { value: JSON.stringify(settings) };
		return (published) => {
			log.info('Public settings published.', {
				actorUid, changedFields: changedPaths(previous, settings), version: published.version?.versionNumber,
			});
			return settingsFromTemplate(published);
		};
	},
});
