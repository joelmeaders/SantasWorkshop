export interface Auth {
	emailAddress: string;
	password: string;
}

export interface EmailChangeRequest {
	mutationId: string;
	emailAddress: string;
	expectedEmailAddress: string;
}

export interface EmailChangeRecoveryDetails {
	reason: 'email-change-incomplete';
	mutationId: string;
	targetEmailAddress: string;
	emailAddress: string | null;
}

export const emailRecoveryMessage = (email: string): string =>
	`Your sign-in email is ${email}. Save the same email again to finish updating your records.`;

export interface UserEmailUid {
	emailAddress: string | null;
	uid: string;
}
