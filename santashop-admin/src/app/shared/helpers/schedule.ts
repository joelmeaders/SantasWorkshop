import { shopSchedule } from '@santashop/core/admin/firestore';

export const getShopSchedule = (
	programYear: number,
	shopDays: readonly number[] = [],
): typeof shopSchedule => [
	...shopSchedule.filter((schedule) => schedule.year !== programYear),
	{
		year: programYear,
		days:
			shopDays.length > 0
				? [...shopDays]
				: (shopSchedule.find((schedule) => schedule.year === programYear)
						?.days ?? []),
	},
].filter((schedule) => schedule.days.length > 0);

// Preserve the first occurrence of each day and the order within it.
export function groupByDay<T, Day>(rows: readonly T[], key: (row: T) => Day): Map<Day, T[]> {
	const groups = new Map<Day, T[]>();
	for (const row of rows) {
		const day = key(row);
		const group = groups.get(day);
		if (group) group.push(row);
		else groups.set(day, [row]);
	}
	return groups;
}
