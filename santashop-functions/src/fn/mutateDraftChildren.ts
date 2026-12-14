import type { Child } from '../models';
import { requireDraftRegistration, requireOpenPreRegistration } from './registrationMutationSupport';
import { mutateRegistration } from './registrationMutation';

export function mutateDraftChildren(
	uid: string,
	mutationId: string,
	operation: 'saveDraftChild' | 'deleteDraftChild',
	updateChildren: (children: Child[]) => Child[],
): Promise<true> {
	return mutateRegistration({ uid, mutationId, operation }, async ({ transaction, ref, registration, readParameters }) => {
		requireOpenPreRegistration(await readParameters());
		const draft = requireDraftRegistration(registration);
		const children = updateChildren([...(draft.children ?? [])]);
		transaction.set(ref, { children }, { merge: true });
		return new Date();
	});
}
