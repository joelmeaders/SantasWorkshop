import { Injectable, inject } from '@angular/core';
import { limit, orderBy, where, type QueryConstraint } from 'firebase/firestore/lite';
import { COLLECTION_SCHEMA, type CheckIn, type Registration, type RegistrationSearchIndex, type User } from '@santashop/models';
import { BehaviorSubject, catchError, defer, map, of, shareReplay, startWith, switchMap, timeout, type Observable } from 'rxjs';
import { AdminReadRepository } from './admin-read-repository.service';

export type SearchState =
	| { status: 'idle' | 'loading' | 'error' }
	| { status: 'ready'; results: RegistrationSearchIndex[] };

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
	private readonly criteria = new BehaviorSubject<QueryConstraint[] | null>(null);

	// Only interactive searches change the results page. Direct reads leave its active criteria alone.
	public readonly state$: Observable<SearchState> = this.criteria.pipe(
		switchMap((criteria) => criteria === null ? of<SearchState>({ status: 'idle' }) :
			defer(() => this.index.readMany([...criteria, limit(50)])).pipe(
				timeout({ first: 5000 }),
				map((results): SearchState => ({ status: 'ready', results })),
				catchError(() => of<SearchState>({ status: 'error' })),
				startWith<SearchState>({ status: 'loading' }),
			),
		),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	public searchByLastNameZip(lastName: string, zipCode: string): void {
		this.criteria.next([
			where('zip', '==', zipCode), ...prefix('lastName', lastName.toLowerCase()), orderBy('lastName', 'asc'),
		]);
	}

	public searchByEmail(emailAddress: string): void {
		this.criteria.next([...prefix('emailAddress', emailAddress.toLowerCase()), orderBy('emailAddress', 'asc')]);
	}

	public searchByCode(code: string): void {
		this.criteria.next([where('code', '==', code.toUpperCase())]);
	}

	public refresh(): void {
		this.criteria.next(this.criteria.value);
	}

	public reset(): void {
		this.criteria.next(null);
	}

	public searchUsersByEmailAddress(emailAddress: string): Observable<User[]> {
		return this.users.readMany([where('emailAddress', '==', emailAddress.toLowerCase())]);
	}

	public readonly searchIndexByName$ = (firstName: string, lastName: string): Observable<RegistrationSearchIndex[]> =>
		this.index.readMany([where('firstName', '==', firstName), ...prefix('lastName', lastName), limit(50)])
			.pipe(map((results) => results ?? []));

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
