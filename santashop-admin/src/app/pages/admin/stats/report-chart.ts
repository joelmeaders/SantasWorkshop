export function chartHour(hour: number, minute = 0): string {
	const minutes = minute ? ':' + String(minute).padStart(2, '0') : '';
	return (hour % 12 || 12) + minutes + (hour < 12 ? 'am' : 'pm');
}

export function chartTotal(values: (number | [number, number] | null)[] = []): number {
	return values.reduce<number>((sum, value) => sum + (Array.isArray(value) ? value[0] : value ?? 0), 0);
}

export function sortByCount<T extends { count: number }>(rows: readonly T[] = []): T[] {
	return [...rows].sort((a, b) => b.count - a.count);
}

export function totalCount(rows: readonly { count: number }[]): number {
	return rows.reduce((sum, row) => sum + row.count, 0);
}
