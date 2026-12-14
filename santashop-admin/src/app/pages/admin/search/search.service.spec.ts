import * as fc from 'fast-check';
import { ByCodePage } from './by-code/by-code.page';
import { ByEmailPage } from './by-email/by-email.page';
import { ByNamePage } from './by-name/by-name.page';
import { ResultsPage } from './results/results.page';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, Subject, Subscription, throwError } from 'rxjs';
import { limit, orderBy, where } from 'firebase/firestore/lite';
import type { RegistrationSearchIndex, User } from '@santashop/models';
import {
	AdminReadRepository,
	type AdminReadCollection,
} from '../../../shared/services/admin-read-repository.service';
import { SearchService, type SearchState } from './search.service';

describe('Staff search', () => {
	let service: SearchService;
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
				ByCodePage,
				ByEmailPage,
				ByNamePage,
				ResultsPage,
				{
					provide: AdminReadRepository,
					useValue: {
						collection: vi
							.fn()
							.mockReturnValueOnce({ readMany: reads })
							.mockReturnValueOnce({ readMany: userReads }),
					},
				},
			],
		});
		service = TestBed.inject(SearchService);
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
		const byName = TestBed.inject(ByNamePage);
		const byEmail = TestBed.inject(ByEmailPage);
		const byCode = TestBed.inject(ByCodePage);
		await fc.assert(
			fc.asyncProperty(
				fc.stringMatching(/^[A-Z][a-z]{1,10}$/),
				fc.stringMatching(/^0\d{4}$/),
				fc.stringMatching(/^[a-z0-9]{7,8}$/),
				async (lastName, zipCode, code) => {
					const emailAddress = lastName + '@EXAMPLE.TEST';
					const name = lastName.toLowerCase(),
						email = emailAddress.toLowerCase();
					byName.form.setValue({ lastName, zipCode });
					byEmail.form.setValue({ emailAddress });
					byCode.form.setValue({ code });
					reads.mockClear();
					for (const source of [byName, byEmail, byCode]) {
						expect(source.form.valid).toBe(true);
						source.search();
						source.reset();
						expect(source.form.valid).toBe(false);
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
