import {
	isRemoved, type ReviewCaseChild, type ReviewCaseDetail, type ReviewCaseRegistration,
} from './registration-review-reader';

function registrationStates(record: ReviewCaseRegistration): string[] {
	const states = [];
	if (record.canceled) states.push('Canceled');
	if (record.checkedIn) states.push('Checked in');
	if (record.accessDisabled) states.push('Shopper access disabled');
	if (record.blacklisted) states.push('Email blocked');
	switch (record.blockOperationPhase) {
		case 'applying': states.push('Sign-in restriction pending'); break;
		case 'failed': states.push('Sign-in restriction needs review'); break;
		case 'cleared': states.push('Verify sign-in separately'); break;
	}
	return states;
}

export function includedChildCount(children: readonly ReviewCaseChild[]): number {
	return children.filter((child) => !isRemoved(child)).length;
}

export function compareRegistrations({ registrations, records }: ReviewCaseDetail): {
	id: string;
	record?: ReviewCaseRegistration | null;
	states: string[];
	sortTime: number;
}[] {
	return registrations.map((id, index) => {
		const record = records?.[index];
		const submitted = Date.parse(record?.submitted ?? '');
		return {
			id, record,
			states: record ? registrationStates(record) : [],
			sortTime: Number.isFinite(submitted) ? submitted : Infinity,
		};
	}).sort((a, b) => a.sortTime === b.sortTime ? 0 : a.sortTime - b.sortTime);
}
