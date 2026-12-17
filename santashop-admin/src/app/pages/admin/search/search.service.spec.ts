import { createEnvironmentInjector, EnvironmentInjector, ApplicationRef, signal } from '@angular/core';
import * as fc from 'fast-check';
import { RegistrationSearch } from './registration-search';
import { Router } from '@angular/router';
import { SearchResults } from './results/search-results';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { limit, orderBy, where } from 'firebase/firestore/lite';
import { COLLECTION_SCHEMA, type RegistrationSearchIndex, type User } from '@santashop/models';
import {
	AdminReadRepository,
	type AdminReadCollection,
} from '../../../shared/services/admin-read-repository.service';
import { LookupService } from '../../../shared/services/lookup.service';

describe('Staff search', () => {
	let service: LookupService;
	let reads: ReturnType<
		typeof vi.fn<AdminReadCollection<RegistrationSearchIndex>['readMany']>
	>;
	let userReads: ReturnType<
		typeof vi.fn<AdminReadCollection<User>['readMany']>
	>;
	const navigateByUrl = vi.fn();

	async function settle(): Promise<void> {
		TestBed.tick();
		await TestBed.inject(ApplicationRef).whenStable();
	}

	beforeEach(() => {
		reads = vi
			.fn<AdminReadCollection<RegistrationSearchIndex>['readMany']>()
			.mockReturnValue(of([]));
		userReads = vi
			.fn<AdminReadCollection<User>['readMany']>()
			.mockReturnValue(of([]));
		navigateByUrl.mockReset();
		TestBed.configureTestingModule({
			providers: [
				{ provide: Router, useValue: { navigateByUrl } },
				SearchResults,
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
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it('starts idle without fetching, including an idle refresh', () => {
		const results = TestBed.inject(SearchResults);
		service.refresh();
		TestBed.tick();
		expect(results.status()).toBe('idle');
		expect(reads).not.toHaveBeenCalled();
	});

	it('limits searches, normalizes case and preserves leading ZIP zeros through each form', async () => {
		const search = TestBed.runInInjectionContext(() => new RegistrationSearch(signal(undefined)));
		TestBed.inject(SearchResults);
		await fc.assert(
			fc.asyncProperty(
				fc.stringMatching(/^[A-Z][a-z]{1,10}$/),
				fc.stringMatching(/^0\d{4}$/),
				fc.stringMatching(/^[a-z0-9]{7,8}$/),
				async (lastName, zipCode, code) => {
					const emailAddress = lastName + '@EXAMPLE.TEST';
					const name = lastName.toLowerCase(),
						email = emailAddress.toLowerCase();
					search.forms.name.setValue({ lastName, zipCode });
					search.forms.email.setValue({ emailAddress });
					search.forms.code.setValue({ code });
					reads.mockClear();
					navigateByUrl.mockClear();
					for (const key of ['name', 'email', 'code'] as const) {
						search.choice.set(key);
						expect(search.form().valid).toBe(true);
						expect(search.submit()).toBe(true);
						await settle();
						search.form().reset();
						expect(search.form().valid).toBe(false);
						expect(search.submit()).toBe(false);
					}
					expect(navigateByUrl).toHaveBeenCalledTimes(3);
					expect(navigateByUrl).toHaveBeenCalledWith('/admin/search/results');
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
					await service.searchUsersByEmailAddress(emailAddress);
					expect(userReads).toHaveBeenLastCalledWith([
						where('emailAddress', '==', email),
					]);
				},
			),
			{ seed: 20261213, numRuns: 15 },
		);
	});
	it('keeps ties stable for each sort without changing the shared results or reading again', async () => {
		const results = TestBed.inject(SearchResults);
		const name = fc.constantFrom('a', 'b', 'c');
		const record = fc.record({
			firstName: name,
			lastName: name,
			emailAddress: fc.constantFrom('a@test.org', 'b@test.org'),
			zip: fc.constantFrom('80201', '80202'),
			customerId: fc.uuid(),
		});
		await fc.assert(
			fc.asyncProperty(
				fc.array(record, { minLength: 6, maxLength: 16 }),
				async (rows) => {
					const original = structuredClone(rows);
					reads.mockClear().mockReturnValue(of(rows));
					service.searchByCode('family');
					await settle();
					for (const [sort, keys] of [
						[results.sortFirst, ['firstName', 'lastName', 'zip']],
						[results.sortLast, ['lastName', 'firstName', 'zip']],
						[
							results.sortEmail,
							['emailAddress', 'lastName', 'firstName'],
						],
					] as const) {
						results.sortBy.set(sort);
						const key = (row: RegistrationSearchIndex): string =>
							keys.map((k) => row[k]).join('|');
						expect(results.results()).toEqual(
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
		const results = TestBed.inject(SearchResults);
		service.searchByCode('DEMO123');
		await settle();
		expect(results.results()).toEqual([match]);
		expect(await service.getSearchIndexByEmailAddress(other.emailAddress)).toEqual(other);
		expect(results.results()).toEqual([match]);
		service.refresh();
		await settle();
		expect(reads.mock.calls[2][0]).toEqual([where('code', '==', 'DEMO123'), limit(50)]);
		expect(results.results()).toEqual([match]);
	});

	it('shares one read, replaces a pending query, and clears on reset', async () => {
		const first = new Subject<RegistrationSearchIndex[]>();
		const second = new Subject<RegistrationSearchIndex[]>();
		reads.mockReturnValueOnce(first).mockReturnValueOnce(second);
		const results = TestBed.inject(SearchResults);
		service.searchByCode('first');
		TestBed.tick();
		expect(results.status()).toBe('loading');
		expect(results.results()).toBeUndefined();
		expect(reads).toHaveBeenCalledOnce();
		service.searchByCode('second');
		TestBed.tick();
		expect(first.observed).toBe(false);
		first.next([{ customerId: 'stale' } as RegistrationSearchIndex]);
		expect(results.results()).toBeUndefined();
		second.next([]);
		await settle();
		expect(results.results()).toEqual([]);
		service.reset();
		TestBed.tick();
		expect(results.results()).toBeUndefined();
		expect(second.observed).toBe(false);
		expect(results.status()).toBe('idle');
		const stalled = new Subject<RegistrationSearchIndex[]>();
		reads.mockReturnValueOnce(stalled);
		service.searchByCode('cancel');
		TestBed.tick();
		service.reset();
		TestBed.tick();
		expect(stalled.observed).toBe(false);
		expect(results.status()).toBe('idle');
	});

	it('reports a failed read and retries the same criteria', async () => {
		reads.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([]));
		const results = TestBed.inject(SearchResults);
		service.searchByEmail('a@example.test');
		await settle();
		expect(results.status()).toBe('error');
		expect(results.results()).toBeUndefined();
		service.refresh();
		await settle();
		expect(results.results()).toEqual([]);
		expect(reads.mock.calls[1]).toEqual(reads.mock.calls[0]);
	});

	it('times out a stalled read and can recover on refresh', async () => {
		vi.useFakeTimers();
		const pending = new Subject<RegistrationSearchIndex[]>();
		reads.mockReturnValueOnce(pending).mockReturnValueOnce(of([]));
		const results = TestBed.inject(SearchResults);
		service.searchByCode('slow');
		TestBed.tick();
		await vi.advanceTimersByTimeAsync(5000);
		expect(results.status()).toBe('error');
		expect(pending.observed).toBe(false);
		service.refresh();
		TestBed.tick();
		await vi.advanceTimersByTimeAsync(0);
		expect(results.results()).toEqual([]);
	});

	it('fetches only for active results and clears the previous staff search on exit', async () => {
		const pending = new Subject<RegistrationSearchIndex[]>();
		reads.mockReturnValueOnce(pending);
		service.searchByCode('again');
		TestBed.tick();
		expect(reads).not.toHaveBeenCalled();
		const scope = createEnvironmentInjector([SearchResults], TestBed.inject(EnvironmentInjector));
		scope.get(SearchResults);
		TestBed.tick();
		expect(pending.observed).toBe(true);
		scope.destroy();
		expect(pending.observed).toBe(false);
		const results = TestBed.inject(SearchResults);
		expect(results.status()).toBe('idle');
		service.searchByCode('again');
		await settle();
		expect(reads).toHaveBeenCalledTimes(2);
		expect(results.results()).toEqual([]);
	});
});
