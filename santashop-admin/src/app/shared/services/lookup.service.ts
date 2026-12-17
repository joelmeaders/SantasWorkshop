import { signal, Injectable, inject } from '@angular/core';
import { limit, orderBy, where, type QueryConstraint } from 'firebase/firestore/lite';
import { COLLECTION_SCHEMA, type CheckIn, type Registration, type RegistrationSearchIndex, type User } from '@santashop/models';
import { firstValueFrom, map, timeout, type Observable } from 'rxjs';
import { AdminReadRepository } from './admin-read-repository.service';

const byName = (): QueryConstraint[] => [orderBy('lastName', 'asc'), orderBy('firstName', 'asc')];

function prefix(field: 'lastName' | 'emailAddress', value: string): QueryConstraint[] {
	return [where(field, '>=', value), where(field, '<=', value + '\uf8ff')];
}

@Injectable({ providedIn: 'root' })
export class LookupService {
	private readonly repo = inject(AdminReadRepository);
	private readonly index = this.repo.collection<RegistrationSearchIndex>(COLLECTION_SCHEMA.registrationSearchIndex);
	private readonly users = this.repo.collection<User>(COLLECTION_SCHEMA.users);
	private readonly registrations = this.repo.collection<Registration>(COLLECTION_SCHEMA.registrations);
	private readonly checkins = this.repo.collection<CheckIn>(COLLECTION_SCHEMA.checkins);
	private readonly query = signal<QueryConstraint[] | null>(null);
	public readonly criteria = this.query.asReadonly();

	public matches(criteria: QueryConstraint[]): Observable<RegistrationSearchIndex[]> {
		return this.index.readMany([...criteria, limit(50)]).pipe(timeout({ first: 5000 }));
	}

	public searchByLastNameZip(lastName: string, zipCode: string): void {
		this.query.set([
			where('zip', '==', zipCode), ...prefix('lastName', lastName.toLowerCase()), orderBy('lastName', 'asc'),
		]);
	}

	public searchByEmail(emailAddress: string): void {
		this.query.set([...prefix('emailAddress', emailAddress.toLowerCase()), orderBy('emailAddress', 'asc')]);
	}

	public searchByCode(code: string): void {
		this.query.set([where('code', '==', code.toUpperCase())]);
	}

	public refresh(): void {
		this.query.update(criteria => criteria && [...criteria]);
	}

	public reset(): void {
		this.query.set(null);
	}

	public searchUsersByEmailAddress(email: string): Promise<User[]> {
		return firstValueFrom(this.users.readMany([where('emailAddress', '==', email.toLowerCase())]));
	}

	public searchIndexByName(firstName: string, lastName: string): Promise<RegistrationSearchIndex[]> {
		return firstValueFrom(this.index.readMany([where('firstName', '==', firstName), ...prefix('lastName', lastName), limit(50)]));
	}

	public searchIndexByQrCode(code: string): Promise<RegistrationSearchIndex[]> {
		return firstValueFrom(this.index.readMany([where('code', '==', code), ...byName(), limit(1)]));
	}

	public readonly getRegistrationByQrCode$ = (code: string): Observable<Registration | undefined> =>
		this.registrations.readMany([where('qrcode', '==', code), ...byName()]).pipe(map((rows) => rows.at(-1)));

	public async getSearchIndexByEmailAddress(email: string): Promise<RegistrationSearchIndex | undefined> {
		const rows = await firstValueFrom(this.index.readMany([where('emailAddress', '==', email), limit(1)]));
		return rows[0];
	}

	public getRegistrationByUid(uid: string): Promise<Registration | undefined> {
		return firstValueFrom(this.registrations.read(uid));
	}

	public getCheckinByUid(uid: string): Promise<CheckIn | undefined> {
		return firstValueFrom(this.checkins.read(uid));
	}
}
