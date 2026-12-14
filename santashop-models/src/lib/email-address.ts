const EMAIL_PATTERN = /^[^\s@]+@[^\s@][^\s@.]*\.[^\s@]+$/;

export const emailMaxLength = 254;

export function isEmailAddress(email: string): boolean {
	return email.length <= emailMaxLength && EMAIL_PATTERN.test(email);
}
