export function reportColors(): { backgroundColor: string[]; borderColor: string[]; borderWidth: number } {
	return {
		backgroundColor: [
			'rgba(255, 99, 132, 0.2)',
			'rgba(255, 159, 64, 0.2)',
			'rgba(255, 205, 86, 0.2)',
			'rgba(75, 192, 192, 0.2)',
			'rgba(54, 162, 235, 0.2)',
			'rgba(153, 102, 255, 0.2)',
			'rgba(201, 203, 207, 0.2)',
		],
		borderColor: [
			'rgb(255, 99, 132)',
			'rgb(255, 159, 64)',
			'rgb(255, 205, 86)',
			'rgb(75, 192, 192)',
			'rgb(54, 162, 235)',
			'rgb(153, 102, 255)',
			'rgb(201, 203, 207)',
		],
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

export function chartTotal(values: (number | [number, number] | null)[] = []): number {
	return values.reduce<number>((sum, value) => sum + (Array.isArray(value) ? value[0] : value ?? 0), 0);
}

export function sortByCount<T extends { count: number }>(rows: readonly T[] = []): T[] {
	return [...rows].sort((a, b) => b.count - a.count);
}

export function totalCount(rows: readonly { count: number }[]): number {
	return rows.reduce((sum, row) => sum + row.count, 0);
}
