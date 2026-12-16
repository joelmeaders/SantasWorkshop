export function readPreference(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

export function savePreference(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		/* Keep the session preference when storage is blocked. */
	}
}
