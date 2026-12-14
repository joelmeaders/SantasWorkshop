import type { DocumentReference, Timestamp } from 'firebase-admin/firestore';
import type { RemoteConfigTemplate } from 'firebase-admin/remote-config';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import admin from '../firebase-admin';
import type { VersionedSettings } from '../models';
import { requireOwner } from '../utility/capabilities';
import { getErrorCode } from '../utility/errors';
import { isLocalPublicParameters, withPublicParametersDeadline } from '../utility/public-parameters';
import { requireObject } from '../utility/callable-validation';

interface SettingsTarget<T extends object> {
	document: string;
	parse(value: unknown): T;
	fromTemplate(template: RemoteConfigTemplate): T;
	apply(template: RemoteConfigTemplate, settings: T, actorUid: string): (published: RemoteConfigTemplate) => T;
	localVersion?(time: Timestamp): string;
	invalidVersion: string;
	invalidSettings: string;
	unconfirmed: string;
}

type Handler<T> = (request: CallableRequest<unknown>) => Promise<VersionedSettings<T>>;

const localEtag = (time?: Timestamp): string => time ? `${time.seconds}:${time.nanoseconds}` : '0';
const conflict = (): HttpsError => new HttpsError('aborted', 'Settings changed. Reload before publishing.');
const confirmed = <T>(template: RemoteConfigTemplate, settings: T): VersionedSettings<T> => ({
	settings, etag: template.etag, version: template.version?.versionNumber ?? '0',
});

/** Compare and publish just the setting the owner reviewed. Never replay an unconfirmed write. */
export function ownerSettings<T extends object>(target: SettingsTarget<T>): { read: Handler<T>; publish: Handler<T> } {
	const fixture = (): DocumentReference => admin.firestore().doc('_testConfig/' + target.document);
	const readLocal = async (): Promise<VersionedSettings<T>> => {
		const snapshot = await fixture().get();
		const time = snapshot.updateTime;
		const etag = localEtag(time);
		const version = time && target.localVersion ? target.localVersion(time) : etag;
		return { settings: target.parse(snapshot.data()), etag, version };
	};
	const read: Handler<T> = async (request) => {
		requireOwner(request);
		requireObject(request.data, []);
		if (isLocalPublicParameters()) return readLocal();
		const template = await withPublicParametersDeadline(admin.remoteConfig().getTemplate());
		return confirmed(template, target.fromTemplate(template));
	};

	const publish: Handler<T> = async (request) => {
		const actor = requireOwner(request);
		const { expectedEtag, settings: input } = requireObject(request.data, ['settings', 'expectedEtag']);
		if (typeof expectedEtag !== 'string' || !expectedEtag.trim() || expectedEtag.trim() === '*')
			throw new HttpsError('invalid-argument', target.invalidVersion);
		let settings: T;
		try {
			settings = target.parse(input);
		} catch {
			throw new HttpsError('invalid-argument', target.invalidSettings);
		}
		if (input === undefined) throw new HttpsError('invalid-argument', 'Settings are required.');

		if (isLocalPublicParameters()) {
			const ref = fixture();
			await admin.firestore().runTransaction(async (tx) => {
				if (localEtag((await tx.get(ref)).updateTime) !== expectedEtag) throw conflict();
				tx.set(ref, settings);
			});
			return readLocal();
		}
		const remote = admin.remoteConfig();
		const template = await withPublicParametersDeadline(remote.getTemplate());
		if (template.etag !== expectedEtag) throw conflict();
		const onPublished = target.apply(template, settings, actor.uid);
		try {
			await remote.validateTemplate(template);
			const published = await remote.publishTemplate(template);
			return confirmed(published, onPublished(published));
		} catch (error) {
			if (getErrorCode(error) === 'remote-config/aborted') throw conflict();
			throw new HttpsError('unavailable', target.unconfirmed);
		}
	};
	return { read, publish };
}
