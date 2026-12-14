/** Scan data can arrive via Firestore Lite, a callable result, or serialized error details. */
export function scanDate(value: unknown): Date | undefined {
	if (value instanceof Date) return value;
	if (!value || typeof value !== 'object') return;
	if ('toDate' in value && typeof value.toDate === 'function') return value.toDate() as Date;
	const stamp = value as Record<string, unknown>;
	const field = (key: string): number | undefined => {
		const part = typeof stamp[key] === 'number' ? stamp[key] : stamp[`_${key}`];
		return typeof part === 'number' ? part : undefined;
	};
	const seconds = field('seconds');
	if (seconds === undefined) return;
	return new Date(seconds * 1000 + Math.floor((field('nanoseconds') ?? 0) / 1_000_000));
}
