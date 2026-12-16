import type { CallableRequest } from 'firebase-functions/v2/https';
import { canonicalizeChild } from './registrationMutationSupport';
import { mutationRequest } from './registrationMutation';
import { mutateDraftChildren } from './mutateDraftChildren';

export default async function saveDraftChild(
	request: CallableRequest<{ mutationId: string; child: unknown }>,
): Promise<true> {
	const { uid, data, mutationId } = mutationRequest(request, 'child');
	const child = canonicalizeChild(data['child']);
	return mutateDraftChildren(uid, mutationId, 'saveDraftChild', (children) => {
		const index = children.findIndex((candidate) => candidate.id === child.id);
		if (index >= 0) children[index] = child;
		else children.push(child);
		return children;
	});
}
