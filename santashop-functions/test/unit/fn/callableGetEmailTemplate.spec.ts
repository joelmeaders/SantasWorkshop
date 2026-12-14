import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';
import { loadEmailTemplateHandlers } from '../helpers/email-template.unit-helper';

const admin = { roles: ['admin', 'checkin'] };
it('reads the current HTML and selected revision independently of revision order', async () => {
	const db = createBackgroundAdminMock();
	const {
		callableGetEmailTemplate: detail,
		callableGetEmailTemplateRevision: revision,
	} = await loadEmailTemplateHandlers(db);
	const numbers = fc.uniqueArray(fc.integer({ min: 1, max: 100 }), {
		minLength: 2,
		maxLength: 6,
	});
	await fc.assert(
		fc.asyncProperty(numbers, fc.boolean(), async (ids, reminder) => {
			const key = reminder ? 'reminder-2026' : 'registration-2026';
			const displayName = reminder
				? 'Reminder 2026'
				: 'Registration 2026';
			const deliveryProfile = reminder
				? 'event-reminder'
				: 'registration-confirmation';
			const field = reminder ? '{{eventName}}' : '{{firstName}}';
			const path = 'emailTemplates/' + key;
			const revisions = ids.map((revisionNumber) => {
				const id = 'rev-' + revisionNumber;
				const htmlStoragePath = path + '/revisions/' + id + '.html';
				const data = {
					id,
					templateKey: key,
					deliveryProfile,
					revisionNumber,
					htmlStoragePath,
					subjectPart: field,
					fieldMappings: [],
					createdOn: new Date(),
				};
				db.setDocSnapshot(path + '/revisions/' + id, data);
				db.setFileContents(
					htmlStoragePath,
					'<p>' + id + field + '</p>',
				);
				return { id, data };
			});
			const currentRevisionId = revisions[1].id;
			db.setDocSnapshot(path, {
				key,
				displayName,
				deliveryProfile,
				currentRevisionId,
				awsTemplateName: key,
				fieldMappings: [],
				createdOn: new Date(),
				updatedOn: new Date(),
			});
			db.setCollectionDocs(path + '/revisions', revisions);
			const result = await detail(createCallableRequest({ key }, admin));
			expect(result.template.displayName).toBe(displayName);
			expect(result.revisions).toHaveLength(ids.length);
			expect(result.currentHtml).toBe(
				'<p>' + currentRevisionId + field + '</p>',
			);
			const revisionId = revisions[0].id;
			const selected = await revision(
				createCallableRequest({ key, revisionId }, admin),
			);
			expect(selected.revision.id).toBe(revisionId);
			expect(selected.html).toBe('<p>' + revisionId + field + '</p>');
		}),
		{
			seed: 20261213,
			numRuns: 18,
			examples: [
				[[1, 2], true],
				[[2, 1], false],
			],
		},
	);
});
it('rejects invalid keys and blank revision IDs', async () => {
	const { callableGetEmailTemplate, callableGetEmailTemplateRevision } =
		await loadEmailTemplateHandlers(createBackgroundAdminMock());
	const invalid = { code: 'invalid-argument' };
	await expect(
		callableGetEmailTemplate(
			createCallableRequest({ key: 'Bad Key!' }, admin),
		),
	).rejects.toMatchObject(invalid);
	await expect(
		callableGetEmailTemplateRevision(
			createCallableRequest(
				{ key: 'reminder-2026', revisionId: '' },
				admin,
			),
		),
	).rejects.toMatchObject(invalid);
});
