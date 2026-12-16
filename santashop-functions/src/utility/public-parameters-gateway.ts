import {
	defaultWaitingListSettings, parsePublicParameters, publicParametersRetryDelay,
	type PublicParameters, type WaitingListSettings,
} from '../models';
import { createFunctionLogger } from './observability';
import { settingsFromTemplate } from './public-parameters';
import { fetchRemoteConfigTemplate, withSettingsDeadline } from './remote-config';
import { waitingListSettingsFromTemplate } from './waiting-list-settings';

const log = createFunctionLogger('publicParametersGateway');

interface RemoteSettings {
	settings: PublicParameters;
	waitingList?: WaitingListSettings;
}

export interface PublicParametersGatewayResponse extends RemoteSettings {
	source: 'fresh' | 'stale';
	lastFreshAt: number;
}

async function fetchRemoteConfigSettings(): Promise<RemoteSettings> {
	const template = await fetchRemoteConfigTemplate(fetch);
	return {
		settings: settingsFromTemplate(template),
		waitingList: waitingListSettingsFromTemplate(template),
	};
}

/** Only an on-time read may replace the pair of settings from one template version. */
export class PublicParametersGatewayCache {
	private current?: RemoteSettings & { lastFreshAt: number };
	private nextAttempt = 0;
	private failures = 0;
	private pending?: Promise<PublicParametersGatewayResponse>;

	constructor(
		private readonly fetchSettings: () => Promise<RemoteSettings> = fetchRemoteConfigSettings,
		private readonly now: () => number = Date.now,
	) {}

	public read(): Promise<PublicParametersGatewayResponse> {
		if (this.pending) return this.pending;
		const startedAt = this.now();
		if (startedAt < this.nextAttempt) {
			if (this.current) return Promise.resolve(this.response(this.current));
			return Promise.reject(new Error('Public settings are not available.'));
		}

		this.pending = withSettingsDeadline(Promise.resolve().then(() => this.fetchSettings()))
			.then(({ settings, waitingList }) => {
				const lastFreshAt = this.now();
				this.current = { settings: parsePublicParameters(settings), waitingList, lastFreshAt };
				this.failures = 0;
				this.nextAttempt = lastFreshAt + 10_000;
				log.info('Public settings gateway refresh succeeded.', {
					source: 'fresh', lastFreshAt, durationMs: Math.max(0, lastFreshAt - startedAt),
				});
				return this.response(this.current);
			})
			.catch((error: unknown) => {
				this.nextAttempt = this.now() + publicParametersRetryDelay(++this.failures);
				log.warn('Public settings gateway refresh failed.', {
					source: this.current ? 'stale' : 'unavailable',
					durationMs: Math.max(0, this.now() - startedAt),
				});
				if (this.current) return this.response(this.current);
				throw error;
			})
			.finally(() => { this.pending = undefined; });
		return this.pending;
	}

	private response(snapshot: RemoteSettings & { lastFreshAt: number }): PublicParametersGatewayResponse {
		return {
			source: this.failures ? 'stale' : 'fresh',
			settings: parsePublicParameters(snapshot.settings),
			waitingList: this.failures || !snapshot.waitingList
				? defaultWaitingListSettings()
				: { ...snapshot.waitingList },
			lastFreshAt: snapshot.lastFreshAt,
		};
	}
}

export const publicParametersGatewayCache = new PublicParametersGatewayCache();
