import { HttpsError } from 'firebase-functions/v2/https';
import { parseWaitingListSettings, WAITING_LIST_REMOTE_CONFIG_KEY as key } from '../models';
import { createFunctionLogger } from '../utility/observability';
import { waitingListSettingsFromTemplate } from '../utility/waiting-list-settings';
import { ownerSettings } from './ownerSettings';

const log = createFunctionLogger('waitingListSettings');

export const { read: readWaitingListSettings, publish: publishWaitingListSettings } = ownerSettings({
	document: 'waitingList',
	parse: parseWaitingListSettings,
	fromTemplate: waitingListSettingsFromTemplate,
	invalidVersion: 'A specific settings version is required.',
	invalidSettings: 'Waiting list settings require two boolean controls.',
	unconfirmed: 'Publication was not confirmed. Reload settings before retrying.',
	apply(template, settings, actorUid) {
		const grouped = Object.values(template.parameterGroups ?? {}).some((group) => group.parameters[key]);
		if (grouped || Object.keys(template.parameters[key]?.conditionalValues ?? {}).length)
			throw new HttpsError('failed-precondition', 'Waiting list controls must be unconditional top-level settings.');
		template.parameters[key] = { valueType: 'JSON', defaultValue: { value: JSON.stringify(settings) } };
		return (published) => {
			log.info('Waiting list controls published.', { actorUid, settings, version: published.version?.versionNumber });
			return settings;
		};
	},
});
