import { signal, Injectable, inject } from '@angular/core';
import { limit, orderBy, where, type QueryConstraint } from 'firebase/firestore/lite';
import { COLLECTION_SCHEMA, type Registration, type RegistrationSearchIndex, type User } from '@santashop/models';
import { firstValueFrom, map, timeout, type Observable } from 'rxjs';
import { AdminReadRepository } from './admin-read-repository.service';

function prefix(field: 'lastName' | 'emailAddress', value: string): QueryConstraint[] {
	return [where(field, '>=', value), where(field, '<=', value + '\uf8ff')];
}

@Injectable({ providedIn: 'root' })
export class LookupService {
	private readonly repo = inject(AdminReadRepository);
	private readonly index = this.repo.collection<RegistrationSearchIndex>(COLLECTION_SCHEMA.registrationSearchIndex);
	private readonly users = this.repo.collection<User>(COLLECTION_SCHEMA.users);
	private readonly registrations = this.repo.collection<Registration>(COLLECTION_SCHEMA.registrations);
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

	public getRegistrationByQrCode$(code: string): Observable<Registration | undefined> {
		return this.registrations.readMany([
			where('qrcode', '==', code), orderBy('lastName', 'asc'), orderBy('firstName', 'asc'),
		]).pipe(map((rows) => rows.at(-1)));
	}

	public async getSearchIndexByEmailAddress(email: string): Promise<RegistrationSearchIndex | undefined> {
		const rows = await firstValueFrom(this.index.readMany([where('emailAddress', '==', email), limit(1)]));
		return rows[0];
	}
}
