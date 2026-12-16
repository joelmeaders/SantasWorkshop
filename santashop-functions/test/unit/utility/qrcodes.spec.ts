import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';

const toBufferMock = vi.fn();

describe('QR code storage helpers', () => {
	let adminMock: ReturnType<typeof createBackgroundAdminMock>;

	beforeEach(() => {
		adminMock = createBackgroundAdminMock();
		toBufferMock.mockReset();
		toBufferMock.mockResolvedValue(Buffer.from('rendered ticket'));
		vi.resetModules();
		vi.doMock('firebase-admin', () => adminMock.module);
		vi.doMock('qrcode', () => ({ toBuffer: toBufferMock }));
		vi.doMock('../../../src/assets/cancelled-registration.png', () => ({
			default: 'data:image/png;base64,Y2FuY2VsbGVk',
		}));
	});

	const loadQrcodes = async () => import('../../../src/utility/qrcodes');

	it('creates unique registration-scoped image paths', async () => {
		const { createQrCodeStoragePath } = await loadQrcodes();
		const first = createQrCodeStoragePath('customer-1');
		const second = createQrCodeStoragePath('customer-1');

		expect(first).toMatch(/^registrations\/customer-1\/[\w-]+\.png$/);
		expect(second).not.toBe(first);
	});

	it('writes a high-error-correction PNG with private cache controls', async () => {
		const { generateQrCode } = await loadQrcodes();
		const path = 'registrations/customer-1/code.png';
		await generateQrCode(path, 'ABCD1234');
		expect(toBufferMock).toHaveBeenCalledWith('ABCD1234', { errorCorrectionLevel: 'high', width: 600, margin: 3 });
		expect(adminMock.getFileRef(path).save).toHaveBeenCalledWith(
			Buffer.from('rendered ticket'),
			expect.objectContaining({
				contentType: 'image/png',
				resumable: false,
				metadata: {
					cacheControl: 'no-store, max-age=0, must-revalidate',
					metadata: {
						firebaseStorageDownloadTokens: expect.any(String),
					},
				},
			}),
		);
	});

	it('reports failed uploads to the caller before any confirmation can be sent', async () => {
		const { generateQrCode } = await loadQrcodes();
		const path = 'registrations/customer-1/code.png';
		adminMock.getFileRef(path).save.mockRejectedValueOnce(new Error('upload interrupted'));
		await expect(generateQrCode(path, 'ABCD1234')).rejects.toThrow('upload interrupted');
	});

	it('reuses a matching signup image after an uncertain write and never replaces a different ticket', async () => {
		const { ensureSignupQrCode } = await loadQrcodes();
		const path = 'registrations/account/setup.png';
		const file = adminMock.getFileRef(path);
		file.getMetadata.mockRejectedValueOnce({ code: 404 });
		file.save.mockImplementationOnce(async (_, options) => {
			file.getMetadata.mockResolvedValue([options.metadata]);
			throw new Error('Lost acknowledgement');
		});
		await ensureSignupQrCode('account', path, 'ABCD1234');
		await ensureSignupQrCode('account', path, 'ABCD1234');
		await expect(ensureSignupQrCode('account', path, 'OTHER123')).rejects.toThrow(/ownership/);
		await expect(ensureSignupQrCode('another', path, 'ABCD1234')).rejects.toThrow(/does not belong/);
		expect(file.save).toHaveBeenCalledExactlyOnceWith(
			Buffer.from('rendered ticket'),
			expect.objectContaining({ preconditionOpts: { ifGenerationMatch: 0 } }),
		);
	});

	it('replaces an image after cancellation and safely deletes a QR image', async () => {
		const { deleteQrCode, replaceQrCodeWithCancelled } = await loadQrcodes();
		const path = 'registrations/customer-1/code.png';

		await replaceQrCodeWithCancelled(path);
		await deleteQrCode(path);

		expect(adminMock.getFileRef(path).save).toHaveBeenCalledWith(
			expect.any(Buffer),
			expect.objectContaining({
				contentType: 'image/png',
				metadata: {
					cacheControl: 'no-store, max-age=0, must-revalidate',
					metadata: {
						firebaseStorageDownloadTokens: expect.any(String),
					},
				},
			}),
		);
		expect(adminMock.getFileRef(path).delete).toHaveBeenCalledWith({
			ignoreNotFound: true,
		});
	});

	it('builds a token-protected Firebase download URL for email delivery', async () => {
		const { getRegistrationQrCodeUrl } = await loadQrcodes();
		const path = 'registrations/customer-1/code.png';

		await expect(getRegistrationQrCodeUrl(path)).resolves.toBe(
			'https://firebasestorage.googleapis.com/v0/b/test-bucket.appspot.com/o/registrations%2Fcustomer-1%2Fcode.png?alt=media&token=test-download-token',
		);
	});
});
