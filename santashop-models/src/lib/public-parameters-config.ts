import type { PublicParameters } from './parameters';
import { PUBLIC_PARAMETERS_RELEASE_DEFAULTS } from './public-parameters.defaults';
import { parsePublicParameters } from './remote-config';

export * from './remote-config';
export const PUBLIC_PARAMETERS_RETRY_DELAYS_MS = [
	10_000, 30_000, 60_000, 300_000,
] as const;

export function publicParametersRetryDelay(failures: number): number {
	const delays = PUBLIC_PARAMETERS_RETRY_DELAYS_MS;
	return delays[Math.min(Math.max(1, failures), delays.length) - 1];
}

export interface VersionedSettings<T> {
	settings: T;
	etag: string;
	version: string;
}

export interface PublishSettingsRequest<T> {
	settings: T;
	expectedEtag: string;
}

export type PublicParametersSettingsResponse = VersionedSettings<PublicParameters>;
export type PublishPublicParametersRequest = PublishSettingsRequest<PublicParameters>;

export interface PublicParametersStatus {
	source: 'defaults' | 'remote' | 'local';
	refreshing: boolean;
	lastUpdatedAt?: number;
	error?: string;
}

export const createDefaultPublicParameters = (): PublicParameters =>
	parsePublicParameters(PUBLIC_PARAMETERS_RELEASE_DEFAULTS);
