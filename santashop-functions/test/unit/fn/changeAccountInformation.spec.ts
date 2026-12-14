import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	createAccountAdminMock,
	type AccountAdminMock,
	loadAccountRegistrationHandlers,
} from '../helpers/account-registration.unit-helper';

describe('changeAccountInformation handler', () => {
	let adminMock: AccountAdminMock;

	let update: Awaited<
		ReturnType<typeof loadAccountRegistrationHandlers>
	>['changeAccountInformation'];
	const profile = { firstName: 'Jovie', lastName: 'Elf', zipCode: '80211' };
	beforeEach(async () => {
		adminMock = createAccountAdminMock();
		adminMock.batchCommit.mockResolvedValue(undefined);
		adminMock.updateUser.mockResolvedValue(undefined);
		({ changeAccountInformation: update } =
			await loadAccountRegistrationHandlers(adminMock));
	});

	it('keeps Auth, the profile, the ticket and the search index consistent for the signed-in user', async () => {
		const name = fc.stringMatching(/^[A-Z][a-z]{1,18}$/);
		const zip = fc.stringMatching(/^\d{5}(-\d{4})?$/);
		const { batchSet, updateUser, batchCommit, getDocRef } = adminMock;
		await fc.assert(
			fc.asyncProperty(
				fc.uuid(),
				name,
				name,
				zip,
				async (uid, firstName, lastName, zipCode) => {
					batchSet.mockClear();
					updateUser.mockClear();
					batchCommit.mockClear();
					const fields = { firstName, lastName, zipCode };
					const request = createCallableRequest(
						{
							...fields,
							firstName: ' ' + firstName,
							lastName: lastName + ' ',
						},
						{ uid },
					);
					expect(await update(request)).toBe(true);
					expect(updateUser).toHaveBeenCalledExactlyOnceWith(uid, {
						displayName: firstName + ' ' + lastName,
					});
					expect(batchSet).toHaveBeenCalledTimes(3);
					for (const collection of ['users', 'registrations']) {
						expect(batchSet).toHaveBeenCalledWith(
							getDocRef(collection + '/' + uid),
							fields,
							{ merge: true },
						);
					}
					expect(batchSet).toHaveBeenCalledWith(
						getDocRef('registrationsearchindex/' + uid),
						{
							firstName: firstName.toLowerCase(),
							lastName: lastName.toLowerCase(),
							displayFirstName: firstName,
							displayLastName: lastName,
							zip: zipCode,
						},
						{ merge: true },
					);
					expect(batchCommit).toHaveBeenCalledOnce();
				},
			),
			{
				seed: 20261213,
				numRuns: 25,
				examples: [
					['user-1', 'Jovie', 'Elf', '80211'],
					['user-2', 'Joe', 'Elf', '01234-1234'],
				],
			},
		);
	});

	it('rejects missing identity and blank fields without writes', async () => {
		await expect(
			update(createCallableRequest(profile, { uid: '' })),
		).rejects.toMatchObject({ code: 'unauthenticated' });
		for (const field of Object.keys(profile)) {
			await expect(
				update(createCallableRequest({ ...profile, [field]: '' })),
			).rejects.toMatchObject({ code: 'invalid-argument' });
		}
		expect(adminMock.updateUser).not.toHaveBeenCalled();
		expect(adminMock.batchSet).not.toHaveBeenCalled();
	});

	it('maps Auth profile failures before writing Firestore', async () => {
		adminMock.updateUser.mockRejectedValue({
			code: 'auth/email-already-exists',
			message: 'Email is already in use.',
		});
		await expect(
			update(createCallableRequest(profile)),
		).rejects.toMatchObject({ code: 'already-exists' });
		expect(adminMock.batchSet).not.toHaveBeenCalled();
	});
	it('reports a commit failure after staging synchronized documents', async () => {
		adminMock.batchCommit.mockRejectedValue(
			new Error('Firestore unavailable'),
		);
		await expect(
			update(createCallableRequest(profile)),
		).rejects.toMatchObject({
			code: 'internal',
			message: 'Error updating user document',
		});
		expect(adminMock.batchSet).toHaveBeenCalledTimes(3);
	});
});
