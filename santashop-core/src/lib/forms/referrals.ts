import directory from '../../assets/referring-agencies.json';

export const referringAgencies: readonly string[] = directory.agencies;

export function matchingReferrals(search: string, choices = referringAgencies): readonly string[] {
	const query = search.toUpperCase();
	return query ? choices.filter((name) => name.toUpperCase().includes(query)) : choices;
}
