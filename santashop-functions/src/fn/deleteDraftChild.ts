import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { requireChildId } from './registrationMutationSupport';
import { mutationRequest } from './registrationMutation';
import { mutateDraftChildren } from './mutateDraftChildren';

export default async function deleteDraftChild(
	request: CallableRequest<{ mutationId: string; childId: number }>,
): Promise<true> {
	const { uid, data, mutationId } = mutationRequest(request, 'childId');
	const childId = requireChildId(data['childId']);
	return mutateDraftChildren(uid, mutationId, 'deleteDraftChild', (children) => {
		const remaining = children.filter((child) => child.id !== childId);
		if (remaining.length === children.length) {
			throw new HttpsError('not-found', 'Child was not found in this registration.');
		}
		return remaining;
	});
}
