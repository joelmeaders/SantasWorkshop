import {
	type RemoteConfigParameter,
	type RemoteConfigTemplate,
} from 'firebase-admin/remote-config';
import admin from '../firebase-admin';
import {
	createDefaultPublicParameters,
	parsePublicParameters,
	parsePublicParametersJson,
	PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY,
	publicParametersRetryDelay,
	jsonDefault, jsonParameter,
	type PublicParameters,
} from '../models';
import { withSettingsDeadline as withPublicParametersDeadline } from './remote-config';
import { createFunctionLogger } from './observability';
import { GoogleAuth } from 'google-auth-library';
import { HttpsError } from 'firebase-functions/v2/https';
import type { PublicParametersGatewayResponse } from './public-parameters-gateway';

export { withPublicParametersDeadline };
export const PUBLIC_PARAMETERS_GATEWAY_URL_ENV =
	'SANTASHOP_REMOTE_CONFIG_GATEWAY_URL';

const log = createFunctionLogger('publicParameters');
export const isLocalPublicParameters = (): boolean => {
	if (process.env['FUNCTIONS_EMULATOR'] === 'true') {
		if (!process.env['FIRESTORE_EMULATOR_HOST'])
			throw new Error(
				'Firestore emulator host is required for local configuration.',
			);
		return true;
	}
	return false;
};
export const managedParameter = (template: RemoteConfigTemplate): RemoteConfigParameter =>
	jsonParameter(template, PUBLIC_PARAMETERS_REMOTE_CONFIG_KEY);

export const settingsFromTemplate = (template: RemoteConfigTemplate): PublicParameters =>
	parsePublicParametersJson(jsonDefault(managedParameter(template)));

/** Check the gateway URL shape; CI verifies project ownership before setting it. */
export const publicParametersGatewayUrl = (): string => {
	const configured = process.env[PUBLIC_PARAMETERS_GATEWAY_URL_ENV]?.trim();
	if (!configured)
		throw new Error(`${PUBLIC_PARAMETERS_GATEWAY_URL_ENV} is required.`);
	let url: URL;
	try {
		url = new URL(configured);
	} catch {
		throw new Error(`${PUBLIC_PARAMETERS_GATEWAY_URL_ENV} must be an HTTPS URL.`);
	}
	if (
		url.protocol !== 'https:' ||
		url.username ||
		url.password ||
		url.port ||
		url.search ||
		url.hash
	)
		throw new Error(`${PUBLIC_PARAMETERS_GATEWAY_URL_ENV} must be a private HTTPS gateway URL.`);
	const isCloudRunUrl =
	/^publicparametersgateway-[a-z0-9-]+\.a\.run\.app$/u.test(url.hostname) &&
		url.pathname === '/';
	if (!isCloudRunUrl)
		throw new Error(`${PUBLIC_PARAMETERS_GATEWAY_URL_ENV} does not identify the public settings gateway.`);
	return url.origin;
};

export const fetchPublicParametersEnvelope = async (
	fetcher: typeof fetch = fetch,
): Promise<PublicParametersGatewayResponse> => {
	const gatewayUrl = publicParametersGatewayUrl();
	const signal = AbortSignal.timeout(10_000);
	const auth = new GoogleAuth();
	const client = await auth.getIdTokenClient(gatewayUrl);
	const token = await client.idTokenProvider.fetchIdToken(gatewayUrl);
	const response = await fetcher(gatewayUrl, {
		headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
		redirect: 'error',
		signal,
	});
	if (!response.ok)
		throw new Error(`Public settings gateway failed with status ${response.status}.`);
	const body = (await response.json()) as Partial<PublicParametersGatewayResponse>;
	if (
		!body ||
		typeof body !== 'object' ||
		(body.source !== 'fresh' && body.source !== 'stale') ||
		typeof body.lastFreshAt !== 'number' ||
		!Number.isFinite(body.lastFreshAt)
	)
		throw new Error('Public settings gateway returned an invalid response.');
	return {
		...body,
		settings: parsePublicParameters(body.settings),
	} as PublicParametersGatewayResponse;
};

export const fetchPublicParametersFromGateway = async (
	fetcher: typeof fetch = fetch,
): Promise<PublicParameters> =>
	(await fetchPublicParametersEnvelope(fetcher)).settings;

/** Configuration is independent of Firestore transactions; in-flight work retains its settings. */
export class PublicParametersCache {
	private current = createDefaultPublicParameters();
	private nextAttempt = 0;
	private failures = 0;
	private pending: Promise<void> | undefined;
	constructor(
		private readonly fetchSettings: () => Promise<PublicParameters>,
		private readonly now: () => number = Date.now,
	) {}
	public read(): PublicParameters {
		if (!this.pending && this.now() >= this.nextAttempt) {
			this.pending = withPublicParametersDeadline(
				Promise.resolve().then(() => this.fetchSettings()),
			)
				.then((value) => {
					this.current = parsePublicParameters(value);
					this.failures = 0;
					this.nextAttempt = this.now() + 10_000;
				})
				.catch(() => {
					this.nextAttempt = this.now() + publicParametersRetryDelay(++this.failures);
					log.warn(
						'Public settings refresh failed; retaining validated settings.',
					);
				})
				.finally(() => {
					this.pending = undefined;
				});
		}
		return parsePublicParameters(this.current);
	}
}
const cache = new PublicParametersCache(fetchPublicParametersFromGateway);

async function localSettings(required: boolean): Promise<PublicParameters> {
	const snapshot = await admin.firestore().doc('_testConfig/publicParameters').get();
	if (snapshot.exists) return parsePublicParameters(snapshot.data());
	if (required) throw new Error('Public settings fixture is missing.');
	return createDefaultPublicParameters();
}

export const getPublicParameters = async (): Promise<PublicParameters> =>
	isLocalPublicParameters() ? localSettings(false) : cache.read();

async function authoritativeSettings(): Promise<PublicParameters> {
	if (isLocalPublicParameters()) return localSettings(true);
	const response = await fetchPublicParametersEnvelope();
	if (response.source !== 'fresh') throw new Error('Public settings are stale.');
	return response.settings;
}

/** Mutations wait for validated settings. A stale snapshot never authorizes a write. */
export async function getPublicParametersForMutation(): Promise<PublicParameters> {
	try {
		return await withPublicParametersDeadline(Promise.resolve().then(authoritativeSettings));
	} catch {
		log.warn('Authoritative public settings are unavailable; rejecting the mutation.');
		throw new HttpsError('unavailable', 'Public settings are temporarily unavailable. Please try again.');
	}
}

/** Resolve after replay checks, and keep one settings snapshot across transaction retries. */
export const createMutationPublicParametersReader = (): (
	() => Promise<PublicParameters>
) => {
	let pending: Promise<PublicParameters> | undefined;
	return () => (pending ??= getPublicParametersForMutation());
};
