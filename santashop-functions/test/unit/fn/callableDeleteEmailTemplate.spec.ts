import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';

describe('callableDeleteEmailTemplate', () => {
	let adminMock: ReturnType<typeof createBackgroundAdminMock>;

	beforeEach(() => {
		adminMock = createBackgroundAdminMock();
		adminMock.batchCommit.mockResolvedValue(undefined);
		vi.resetModules();
		vi.doMock('firebase-admin', () => adminMock.module);
	});

	const loadHandler = async () =>
		(await import('../../../src/fn/callableDeleteEmailTemplate')).default;

	it('deletes template html, every revision, and the template document', async () => {
		const handler = await loadHandler();
		adminMock.setDocSnapshot('emailTemplates/registration-2026', {
			key: 'registration-2026',
			awsTemplateName: 'ses-template',
		});
		adminMock.setDocSnapshot('emailTemplateNames/ses-template', {
			templateKey: 'registration-2026',
		});
		const revisionRef = adminMock.getDocRef(
			'emailTemplates/registration-2026/revisions/rev-1',
		);
		adminMock
			.getCollectionRef('emailTemplates/registration-2026/revisions')
			.get.mockResolvedValue({
				docs: [
					{
						ref: revisionRef,
						data: () => ({
							htmlStoragePath:
								'emailTemplates/registration-2026/revisions/rev-1.html',
						}),
					},
				],
			});

		await expect(
			handler({
				data: { key: 'registration-2026' },
				auth: {
					uid: 'admin-1',
					token: { roles: ['admin', 'checkin'] },
				},
			} as never),
		).resolves.toBeUndefined();

		expect(
			adminMock.getFileRef(
				'emailTemplates/registration-2026/revisions/rev-1.html',
			).delete,
		).toHaveBeenCalledWith();
		const paths = adminMock.batchDelete.mock.calls.map(([ref]) => ref.path);
		expect(new Set(paths)).toEqual(new Set([
			revisionRef.path, 'emailTemplates/registration-2026', 'emailTemplateNames/ses-template',
		]));
		expect(adminMock.batchCommit).toHaveBeenCalledTimes(1);
	});

	it('keeps the saved HTML readable when the metadata deletion fails', async () => {
		const handler = await loadHandler();
		const path = 'emailTemplates/registration-2026';
		const htmlStoragePath = path + '/revisions/r1.html';
		adminMock.setDocSnapshot(path, { key: 'registration-2026' });
		adminMock.getCollectionRef(path + '/revisions').get.mockResolvedValue({
			docs: [{ ref: adminMock.getDocRef(path + '/revisions/r1'), data: () => ({ htmlStoragePath }) }],
		});
		adminMock.batchCommit.mockRejectedValueOnce(new Error('No changes committed'));
		await expect(handler({
			data: { key: 'registration-2026' },
			auth: { uid: 'admin-1', token: { roles: ['admin'] } },
		} as never)).rejects.toThrow('No changes committed');
		expect(adminMock.getFileRef(htmlStoragePath).delete).not.toHaveBeenCalled();
	});

	it.each([
		[
			'caller is not an admin',
			{
				data: { key: 'registration-2026' },
				auth: { uid: 'user', token: {} },
			},
			'permission-denied',
		],
		[
			'key is omitted',
			{
				data: {},
				auth: { uid: 'admin', token: { roles: ['admin', 'checkin'] } },
			},
			'invalid-argument',
		],
	])('rejects when %s', async (_description, request, code) => {
		const handler = await loadHandler();
		await expect(handler(request as never)).rejects.toMatchObject({ code });
	});
});
