export function reportColors(): { backgroundColor: string[]; borderColor: string[]; borderWidth: number } {
	const colors = ['255, 99, 132', '255, 159, 64', '255, 205, 86', '75, 192, 192',
		'54, 162, 235', '153, 102, 255', '201, 203, 207'];
	return {
		backgroundColor: colors.map((rgb) => `rgba(${rgb}, 0.2)`),
		borderColor: colors.map((rgb) => `rgb(${rgb})`),
		borderWidth: 1,
	};
}

export const reportLabels = {
	clamp: false,
	color: '#FFF',
	align: 'end' as const,
	anchor: 'start' as const,
	textAlign: 'start' as const,
	textShadowColor: '#000',
	textShadowBlur: 5,
	textStrokeColor: '#000',
	textStrokeWidth: 2,
	font: {
		size: 20,
		weight: 'bold' as const,
	},
};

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
