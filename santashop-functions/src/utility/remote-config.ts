import type { RemoteConfigTemplate } from 'firebase-admin/remote-config';
import admin from '../firebase-admin';

const timeoutMs = 10_000;

/** Bound the full read including credentials and the HTTP request. */
export async function withSettingsDeadline<T>(
	operation: Promise<T>,
	message = 'Public settings request timed out.',
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			operation,
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(() => reject(new Error(message)), timeoutMs);
				timer.unref();
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** Read one template without the Admin SDK retry loop or redirects. */
export async function fetchRemoteConfigTemplate(fetcher: typeof fetch): Promise<RemoteConfigTemplate> {
	const { projectId, credential } = admin.app().options;
	const project = projectId ?? process.env['GCLOUD_PROJECT'] ?? process.env['GCP_PROJECT'];
	if (!project || !credential) throw new Error('Remote Config requires a project and runtime credential.');
	const signal = AbortSignal.timeout(timeoutMs);
	const token = await credential.getAccessToken();
	if (!token.access_token) throw new Error('Remote Config requires a Google access token.');
	const response = await fetcher(
		`https://firebaseremoteconfig.googleapis.com/v1/projects/${encodeURIComponent(project)}/remoteConfig`,
		{
			headers: { Accept: 'application/json', Authorization: `Bearer ${token.access_token}` },
			redirect: 'error',
			signal,
		},
	);
	if (!response.ok) throw new Error(`Remote Config request failed with status ${response.status}.`);
	return await response.json() as RemoteConfigTemplate;
}
