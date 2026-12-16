import * as fc from 'fast-check';
import { SearchPage } from './search.page';
import { provideRouter } from '@angular/router';
import { ResultsPage } from './results/results.page';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, Subject, Subscription, throwError } from 'rxjs';
import { limit, orderBy, where } from 'firebase/firestore/lite';
import { COLLECTION_SCHEMA, type RegistrationSearchIndex, type User } from '@santashop/models';
import {
	AdminReadRepository,
	type AdminReadCollection,
} from '../../../shared/services/admin-read-repository.service';
import { LookupService, type SearchState } from '../../../shared/services/lookup.service';

describe('Staff search', () => {
	let service: LookupService;
	let reads: ReturnType<
		typeof vi.fn<AdminReadCollection<RegistrationSearchIndex>['readMany']>
	>;
	let userReads: ReturnType<
		typeof vi.fn<AdminReadCollection<User>['readMany']>
	>;
	let subscriptions: Subscription;
	let states: SearchState[];
	beforeEach(() => {
		reads = vi
			.fn<AdminReadCollection<RegistrationSearchIndex>['readMany']>()
			.mockReturnValue(of([]));
		userReads = vi
			.fn<AdminReadCollection<User>['readMany']>()
			.mockReturnValue(of([]));
		subscriptions = new Subscription();
		states = [];
		TestBed.configureTestingModule({
			providers: [
				provideRouter([]),
				SearchPage,
				ResultsPage,
				{
					provide: AdminReadRepository,
					useValue: {
						collection: (name: string) => ({
							readMany: name === COLLECTION_SCHEMA.registrationSearchIndex ? reads : userReads,
						}),
					},
				},
			],
		});
		service = TestBed.inject(LookupService);
		subscriptions.add(
			service.state$.subscribe((state) => states.push(state)),
		);
	});
	afterEach(() => {
		subscriptions.unsubscribe();
		vi.useRealTimers();
	});

	it('starts idle without fetching, including an idle refresh', () => {
		service.refresh();
		expect(states.at(-1)).toEqual({ status: 'idle' });
		expect(reads).not.toHaveBeenCalled();
	});

	it('limits searches, normalizes case and preserves leading ZIP zeros through each form', async () => {
		const page = TestBed.inject(SearchPage);
		await fc.assert(
			fc.asyncProperty(
				fc.stringMatching(/^[A-Z][a-z]{1,10}$/),
				fc.stringMatching(/^0\d{4}$/),
				fc.stringMatching(/^[a-z0-9]{7,8}$/),
				async (lastName, zipCode, code) => {
					const emailAddress = lastName + '@EXAMPLE.TEST';
					const name = lastName.toLowerCase(),
						email = emailAddress.toLowerCase();
					page.forms.name.setValue({ lastName, zipCode });
					page.forms.email.setValue({ emailAddress });
					page.forms.code.setValue({ code });
					reads.mockClear();
					for (const key of ['name', 'email', 'code'] as const) {
						page.choice.set(key);
						expect(page.form().valid).toBe(true);
						expect(page.search()).toBe(true);
						page.form().reset();
						expect(page.form().valid).toBe(false);
						expect(page.search()).toBe(false);
					}
					expect(reads.mock.calls.map(([query]) => query)).toEqual([
						[
							where('zip', '==', zipCode),
							where('lastName', '>=', name),
							where('lastName', '<=', name + '\uf8ff'),
							orderBy('lastName', 'asc'),
							limit(50),
						],
						[
							where('emailAddress', '>=', email),
							where('emailAddress', '<=', email + '\uf8ff'),
							orderBy('emailAddress', 'asc'),
							limit(50),
						],
						[where('code', '==', code.toUpperCase()), limit(50)],
					]);
					await firstValueFrom(
						service.searchUsersByEmailAddress(emailAddress),
					);
					expect(userReads).toHaveBeenLastCalledWith([
						where('emailAddress', '==', email),
					]);
				},
			),
			{ seed: 20261213, numRuns: 15 },
		);
	});
	it('keeps ties stable for each sort without changing the shared results or reading again', () => {
		const page = TestBed.inject(ResultsPage);
		const name = fc.constantFrom('a', 'b', 'c');
		const record = fc.record({
			firstName: name,
			lastName: name,
			emailAddress: fc.constantFrom('a@test.org', 'b@test.org'),
			zip: fc.constantFrom('80201', '80202'),
			customerId: fc.uuid(),
		});
		fc.assert(
			fc.property(
				fc.array(record, { minLength: 6, maxLength: 16 }),
				(rows) => {
					const original = structuredClone(rows);
					reads.mockClear().mockReturnValue(of(rows));
					service.searchByCode('family');
					for (const [sort, keys] of [
						[page.sortFirst, ['firstName', 'lastName', 'zip']],
						[page.sortLast, ['lastName', 'firstName', 'zip']],
						[
							page.sortEmail,
							['emailAddress', 'lastName', 'firstName'],
						],
					] as const) {
						page.setSortType(sort);
						const key = (row: RegistrationSearchIndex): string =>
							keys.map((k) => row[k]).join('|');
						expect(page.searchResults()).toEqual(
							[...original].sort((a, b) =>
								key(a).localeCompare(key(b)),
							),
						);
					}
					expect(rows).toEqual(original);
					expect(reads).toHaveBeenCalledOnce();
				},
			),
			{ seed: 20261213, numRuns: 20 },
		);
	});

	it('keeps the active search and its refresh criteria when another page reads a single index entry', async () => {
		const row = (customerId: string): RegistrationSearchIndex => ({
			customerId, firstName: 'Test', lastName: 'Fixture', emailAddress: customerId + '@example.test', zip: '01234',
		});
		const match = row('active');
		const other = row('other');
		reads.mockReturnValueOnce(of([match])).mockReturnValueOnce(of([other])).mockReturnValueOnce(of([match]));
		service.searchByCode('DEMO123');
		const previous = states.at(-1);
		expect(await firstValueFrom(service.getSearchIndexByEmailAddress$(other.emailAddress))).toEqual(other);
		expect(states.at(-1)).toEqual(previous);
		service.refresh();
		expect(reads.mock.calls[2][0]).toEqual([where('code', '==', 'DEMO123'), limit(50)]);
		expect(states.at(-1)).toEqual({ status: 'ready', results: [match] });
	});

	it('shares one read, replaces a pending query, and clears on reset', () => {
		const first = new Subject<RegistrationSearchIndex[]>();
		const second = new Subject<RegistrationSearchIndex[]>();
		reads.mockReturnValueOnce(first).mockReturnValueOnce(second);
		service.searchByCode('first');
		const page = TestBed.inject(ResultsPage);
		expect(reads).toHaveBeenCalledTimes(1);
		expect(states.at(-1)).toEqual({ status: 'loading' });
		service.searchByCode('second');
		expect(first.observed).toBe(false);
		first.next([{ customerId: 'stale' } as RegistrationSearchIndex]);
		expect(states.at(-1)).toEqual({ status: 'loading' });
		expect(page.searchResults()).toBeUndefined();
		second.next([]);
		expect(page.searchResults()).toEqual([]);
		expect(states.at(-1)).toEqual({ status: 'ready', results: [] });
		page.reset();
		expect(page.searchResults()).toBeUndefined();
		expect(second.observed).toBe(false);
		expect(states.at(-1)).toEqual({ status: 'idle' });
	});

	it('reports an error and retries the same criteria without completing state', () => {
		reads
			.mockReturnValueOnce(throwError(() => new Error('offline')))
			.mockReturnValueOnce(of([]));
		const page = TestBed.inject(ResultsPage);
		service.searchByEmail('a@example.test');
		expect(states.at(-1)).toEqual({ status: 'error' });
		page.refresh();
		expect(page.searchResults()).toEqual([]);
		expect(reads.mock.calls[1]).toEqual(reads.mock.calls[0]);
		page.ionViewWillLeave();
		expect(page.state().status).toBe('idle');
		service.searchByCode('another');
		expect(reads).toHaveBeenCalledTimes(3);
		expect(states.at(-1)).toEqual({ status: 'ready', results: [] });
	});

	it('times out a stalled read and can recover on refresh', async () => {
		vi.useFakeTimers();
		const pending = new Subject<RegistrationSearchIndex[]>();
		reads.mockReturnValueOnce(pending).mockReturnValueOnce(of([]));
		service.searchByCode('slow');
		await vi.advanceTimersByTimeAsync(5000);
		expect(states.at(-1)).toEqual({ status: 'error' });
		expect(pending.observed).toBe(false);
		service.refresh();
		expect(states.at(-1)).toEqual({ status: 'ready', results: [] });
	});

	it('releases the last subscription and fetches fresh data on resubscription', () => {
		const pending = new Subject<RegistrationSearchIndex[]>();
		reads.mockReturnValue(pending);
		service.searchByCode('again');
		subscriptions.unsubscribe();
		expect(pending.observed).toBe(false);
		subscriptions = service.state$.subscribe();
		expect(reads).toHaveBeenCalledTimes(2);
	});
});
