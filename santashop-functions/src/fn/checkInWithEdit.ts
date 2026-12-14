import type { CallableRequest } from 'firebase-functions/v2/https';
import type { CheckInRequest } from '../models';
import { checkInRegistration } from './checkIn';

export default function checkInWithEdit(request: CallableRequest<CheckInRequest>): Promise<number> {
	return checkInRegistration(request, 'edit');
}
