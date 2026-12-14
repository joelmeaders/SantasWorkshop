export interface Child {
	id?: number;
	firstName: string;
	lastName: string;
	dateOfBirth: Date;
	ageGroup?: AgeGroup;
	toyType?: ToyType;
	programYearAdded?: number;
	enabled: boolean;
	error?: string;
}

export enum AgeGroup {
	age02 = '0-2',
	age35 = '3-5',
	age68 = '6-8',
	age911 = '9-11',
}

export enum ToyType {
	infant = 'infants',
	boy = 'boys',
	girl = 'girls',
}

export function ageOn(birthday: Date, today: Date): number {
	const beforeBirthday = today.getMonth() < birthday.getMonth() ||
		(today.getMonth() === birthday.getMonth() && today.getDate() < birthday.getDate());
	return today.getFullYear() - birthday.getFullYear() - Number(beforeBirthday);
}

export function childAgeGroup(age: number): AgeGroup | undefined {
	if (!(age >= 0 && age < 12)) return undefined;
	if (age < 3) return AgeGroup.age02;
	if (age < 6) return AgeGroup.age35;
	return age < 9 ? AgeGroup.age68 : AgeGroup.age911;
}
