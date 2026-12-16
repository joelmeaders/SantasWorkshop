import admin from '../firebase-admin';
import { readEmailSending as emailSendingFromTemplate } from '../models';
import { createFunctionLogger } from './observability';
import { fetchRemoteConfigTemplate, withSettingsDeadline } from './remote-config';

export { EMAIL_SENDING_PARAMETER } from '../models';
export { emailSendingFromTemplate };
export const EMAIL_SETTING_CACHE_MS = 180_000;
const log = createFunctionLogger('emailSending');

export const fetchEmailSendingEnabled = async (
	fetcher: typeof fetch = fetch,
): Promise<boolean> => {
	if (process.env['FUNCTIONS_EMULATOR'] === 'true') {
		if (process.env['SANTASHOP_SEND_EMAILS_FROM_EMULATOR'] !== 'true')
			return false;
		if (!process.env['FIRESTORE_EMULATOR_HOST']) {
			throw new Error(
				'The email setting requires a verified Firestore emulator.',
			);
		}
		const snapshot = await admin
			.firestore()
			.doc('_testConfig/emailSending')
			.get();
		return snapshot.data()?.['enabled'] === true;
	}
	return emailSendingFromTemplate(await fetchRemoteConfigTemplate(fetcher));
};

/** Refresh before sending; expired permission is never reused after a failed read. */
export class EmailSendingCache {
	private enabled = false;
	private expiresAt = 0;
	private pending?: Promise<boolean>;

	constructor(
		private readonly fetchSetting: () => Promise<boolean> = fetchEmailSendingEnabled,
		private readonly now: () => number = Date.now,
	) {}

	public read(): Promise<boolean> {
		if (this.now() < this.expiresAt) return Promise.resolve(this.enabled);
		if (this.pending) return this.pending;
		const startedAt = this.now();
		this.pending = withSettingsDeadline(
			Promise.resolve().then(() => this.fetchSetting()), 'Email setting request timed out.',
		)
			.then((enabled) => {
				if (typeof enabled !== 'boolean') throw new Error('Invalid email setting.');
				return enabled;
			})
			.catch(() => {
				log.warn('Email sending blocked because the remote setting is unavailable.');
				return false;
			})
			.then((enabled) => {
				this.enabled = enabled;
				this.expiresAt = startedAt + EMAIL_SETTING_CACHE_MS;
				return enabled;
			})
			.finally(() => { this.pending = undefined; });
		return this.pending;
	}
}

const cache = new EmailSendingCache();
export const isEmailSendingEnabled = (): Promise<boolean> => cache.read();
