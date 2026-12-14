import * as qrcode from 'qrcode';
import { createHash, randomUUID } from 'node:crypto';
import { getErrorCode } from './errors';
import admin from '../firebase-admin';
import { getCancelledRegistrationAsset } from './bundled-assets';

const TOKEN = 'firebaseStorageDownloadTokens';
const image = (path: string) => admin.storage().bucket().file(path);

export const createQrCodeStoragePath = (uid: string): string =>
	`registrations/${uid}/${randomUUID()}.png`;

interface SignupOwner {
	signupOwnerUid: string;
	signupCodeHash: string;
}

// Await Storage completion. The QR encoder's stream API returns before upload.
async function saveImage(path: string, contents: Buffer, owner?: SignupOwner): Promise<void> {
	await image(path).save(contents, {
		resumable: false,
		contentType: 'image/png',
		...(owner && { preconditionOpts: { ifGenerationMatch: 0 } }),
		metadata: {
			cacheControl: 'no-store, max-age=0, must-revalidate',
			metadata: { [TOKEN]: randomUUID(), ...owner },
		},
	});
}

function render(code: string): Promise<Buffer> {
	return qrcode.toBuffer(code, { errorCorrectionLevel: 'high', width: 600, margin: 3 });
}

export async function ensureSignupQrCode(uid: string, path: string, code: string): Promise<void> {
	if (!path.startsWith(`registrations/${uid}/`))
		throw new Error('Signup QR path does not belong to this account.');
	const signupCodeHash = createHash('sha256').update(code).digest('hex');
	const verifyExisting = async (): Promise<boolean> => {
		try {
			const [{ metadata }] = await image(path).getMetadata();
			if (metadata?.['signupOwnerUid'] !== uid || metadata?.['signupCodeHash'] !== signupCodeHash)
				throw new Error('Signup QR ownership does not match. Contact support.');
			return true;
		} catch (error) {
			if (getErrorCode(error) === '404') return false;
			throw error;
		}
	};
	if (await verifyExisting()) return;
	try {
		await saveImage(path, await render(code), { signupOwnerUid: uid, signupCodeHash });
	} catch (error) {
		if (!(await verifyExisting())) throw error;
	}
}

export async function generateQrCode(path: string, code: string): Promise<void> {
	await saveImage(path, await render(code));
}

export function replaceQrCodeWithCancelled(path: string): Promise<void> {
	return saveImage(path, getCancelledRegistrationAsset());
}

export async function getRegistrationQrCodeUrl(path: string): Promise<string> {
	const bucket = admin.storage().bucket();
	const file = bucket.file(path);
	const [{ metadata }] = await file.getMetadata();
	const token = metadata?.[TOKEN];
	if (typeof token !== 'string' || !token)
		throw new Error('Registration QR image download token is unavailable.');
	return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket.name)}/o/${encodeURIComponent(path)}?alt=media&token=${encodeURIComponent(token)}`;
}

export async function deleteQrCode(path: string): Promise<void> {
	await image(path).delete({ ignoreNotFound: true });
}
