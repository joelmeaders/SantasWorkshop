import { dateToCalendarString } from '@santashop/core/admin/firestore';
import type { Child } from '@santashop/models';

// Callable registrations store each local birthday as midnight UTC.
export function registrationChildren(children?: Child[]): Child[] | undefined {
	return children?.map((child) => ({
		...child,
		dateOfBirth: new Date(`${dateToCalendarString(child.dateOfBirth)}T00:00:00.000Z`),
	}));
}
