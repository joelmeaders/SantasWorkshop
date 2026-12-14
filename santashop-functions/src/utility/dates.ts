import { childAgeGroup, type AgeGroup } from '../models';

export { ageOn as getAgeFromDate } from '../models';

export function getAgeGroupFromAge(ageInYears: number): AgeGroup {
	const group = childAgeGroup(ageInYears);
	if (!group) throw new Error('invalid age');
	return group;
}
