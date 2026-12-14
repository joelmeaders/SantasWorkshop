import { Injectable, inject } from '@angular/core';
import { limit, orderBy, where } from 'firebase/firestore/lite';
import { COLLECTION_SCHEMA, type CheckIn, type Registration, type RegistrationSearchIndex } from '@santashop/models';
import { map, type Observable } from 'rxjs';
import { AdminReadRepository } from './admin-read-repository.service';

const byName = (): ReturnType<typeof orderBy>[] => [orderBy('lastName', 'asc'), orderBy('firstName', 'asc')];

@Injectable({ providedIn: 'root' })
export class LookupService {
	private readonly repo = inject(AdminReadRepository);
	private readonly index = this.repo.collection<RegistrationSearchIndex>(COLLECTION_SCHEMA.registrationSearchIndex);
	private readonly registrations = this.repo.collection<Registration>(COLLECTION_SCHEMA.registrations);
	private readonly checkins = this.repo.collection<CheckIn>(COLLECTION_SCHEMA.checkins);

	public readonly searchIndexByName$ = (firstName: string, lastName: string): Observable<RegistrationSearchIndex[]> =>
		this.index.readMany([
			where('firstName', '==', firstName),
			where('lastName', '>=', lastName),
			where('lastName', '<=', lastName + '\uf8ff'),
			limit(50),
		]).pipe(map((results) => results ?? []));

	public readonly searchIndexByQrCode$ = (code: string): Observable<RegistrationSearchIndex[]> =>
		this.index.readMany([where('code', '==', code), ...byName(), limit(1)]).pipe(map((results) => results ?? []));

	public readonly getRegistrationByQrCode$ = (code: string): Observable<Registration | undefined> =>
		this.registrations.readMany([where('qrcode', '==', code), ...byName()]).pipe(map((rows) => rows.at(-1)));

	public readonly getSearchIndexByEmailAddress$ = (email: string): Observable<RegistrationSearchIndex | undefined> =>
		this.index.readMany([where('emailAddress', '==', email), limit(1)]).pipe(map((rows) => rows.at(-1)));

	public readonly getRegistrationByUid$ = (uid: string): Observable<Registration | undefined> =>
		this.registrations.read(uid);

	public readonly getCheckinByUid$ = (uid: string): Observable<CheckIn | undefined> =>
		this.checkins.read(uid);
}
