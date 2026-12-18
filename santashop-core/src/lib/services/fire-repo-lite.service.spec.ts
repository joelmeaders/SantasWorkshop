import * as fc from 'fast-check';
import * as firebaseFirestore from 'firebase/firestore/lite';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, toArray, type Observable } from 'rxjs';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { FIREBASE_FIRESTORE } from '../tokens';

import { readAppointmentSlots } from './appointment-slots';
import { FireRepoLite } from './fire-repo-lite.service';

// Use the shared Firestore mock so date helpers in other suites still receive Timestamp.
const sdk: Record<'addDoc' | 'collection' | 'deleteDoc' | 'doc' | 'getDoc' | 'getDocs' | 'query' | 'setDoc', Mock> =
	vi.mocked(firebaseFirestore);

interface Item {
	id?: string;
	name: string;
}
const item = fc.record({ id: fc.uuid(), name: fc.string() });
const options = { seed: 20261213, numRuns: 40 };

describe('FireRepoLite with FirestoreWrapper', () => {
	let service: FireRepoLite;
	const firestore = {};
	const collection = { path: 'records' };
	const query = { type: 'query' };
	beforeEach(() => {
		vi.clearAllMocks();
		TestBed.configureTestingModule({
			providers: [{ provide: FIREBASE_FIRESTORE, useValue: firestore }],
		});
		service = TestBed.inject(FireRepoLite);
		sdk.collection.mockReturnValue(collection);
		sdk.query.mockReturnValue(query);
	});

	it('uses generated and supplied IDs and keeps writes on the requested path', async () => {
		const check = fc.asyncProperty(
			fc.uuid(),
			item,
			fc.boolean(),
			async (path, { id, name }, merge) => {
				vi.clearAllMocks();
				const value = { name };
				const generated = {
					id: 'new-' + id,
					withConverter: vi.fn().mockReturnThis(),
				};
				sdk.collection.mockImplementation((_, path) => ({ path }));
				sdk.doc.mockImplementation(({ path }, key) => ({
					path,
					id: key ?? generated.id,
				}));
				sdk.addDoc.mockResolvedValue(generated);
				sdk.setDoc.mockResolvedValue(undefined);
				sdk.deleteDoc.mockResolvedValue(undefined);
				expect(service.randomId()).toBe(generated.id);
				expect(sdk.collection).toHaveBeenCalledWith(firestore, '_');
				expect(sdk.doc).toHaveBeenCalledWith({ path: '_' });
				const repo = service.collection<Item>(path);
				expect(repo.collectionPathName).toBe(path);
				expect(await firstValueFrom(repo.add(value))).toBe(generated);
				expect(sdk.addDoc).toHaveBeenCalledExactlyOnceWith(
					{ path },
					value,
				);
				const reference = { path, id };
				const converter = generated.withConverter.mock.calls[0][0];
				expect(converter.toFirestore(value)).toEqual(value);
				expect(converter.fromFirestore({ data: () => value })).toEqual(
					value,
				);
				expect(await firstValueFrom(repo.addById(id, value))).toEqual(
					reference,
				);
				expect(
					await firstValueFrom(repo.update(id, value, merge)),
				).toEqual(reference);
				expect(sdk.setDoc.mock.calls).toEqual([
					[reference, value],
					[reference, value, { merge }],
				]);
				await firstValueFrom(repo.delete(id));
				expect(sdk.deleteDoc).toHaveBeenCalledExactlyOnceWith(
					reference,
				);
				expect(sdk.collection).toHaveBeenCalledWith(firestore, path);
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				['registrations', { id: '12345', name: 'First' }, true],
				['records', { id: 'one', name: 'First' }, false],
			],
		});
	});
	it('preserves snapshot order and includes document IDs only when requested', async () => {
		const repo = service.collection<Item>('records');
		sdk.doc.mockImplementation((_, id) => ({ id }));
		const check = fc.asyncProperty(
			fc.array(item, { maxLength: 8 }),
			fc.boolean(),
			async (values, withId) => {
				const docs = values.map(({ id, name }) => ({
					id,
					data: (): Item => ({ name }),
					exists: (): boolean => true,
				}));
				const idField = withId ? 'id' : undefined;
				const expected = withId
					? values
					: values.map(({ name }) => ({ name }));
				sdk.getDocs.mockResolvedValueOnce({ docs });
				const constraints = withId
					? [{ type: 'where' } as never]
					: undefined;
				expect(
					await firstValueFrom(repo.readMany(constraints, idField)),
				).toEqual(expected);
				expect(sdk.query).toHaveBeenLastCalledWith(
					collection,
					...(constraints ?? []),
				);
				expect(sdk.getDocs).toHaveBeenLastCalledWith(query);
				for (const [i, doc] of docs.entries()) {
					sdk.getDoc.mockResolvedValueOnce(doc);
					expect(
						await firstValueFrom(repo.read(doc.id, idField)),
					).toEqual(expected[i]);
					expect(sdk.getDoc).toHaveBeenLastCalledWith({ id: doc.id });
					expect(sdk.doc).toHaveBeenLastCalledWith(
						collection,
						doc.id,
					);
				}
				for (const exists of [true, false]) {
					sdk.getDoc.mockResolvedValueOnce({ exists: () => exists, data: () => undefined });
					expect(
						await firstValueFrom(repo.read('missing', idField)),
					).toBeUndefined();
				}
			},
		);
		await fc.assert(check, options);
	});
	it('reads open slots once per request and surfaces errors for an explicit retry', async () => {
		const slot = (id: string, time: number, reserved = 0): object => ({
			id,
			data: () => ({
				dateTime: firebaseFirestore.Timestamp.fromDate(new Date(time)), maxSlots: 2, slotsReserved: reserved,
			}),
		});
		sdk.getDocs.mockResolvedValueOnce({ docs: [slot('later', 2), slot('full', 3, 2), slot('first', 1)] })
			.mockRejectedValueOnce({ code: 'unknown' })
			.mockResolvedValueOnce({ docs: [slot('full', 3, 1)] })
			.mockRejectedValueOnce({ code: 'permission-denied' });
		const slots = readAppointmentSlots(service, 2026, 'open');
		const first = await firstValueFrom(slots.pipe(toArray()));
		expect(first.map(rows => rows.map(row => row.id))).toEqual([['first', 'later']]);
		await expect(firstValueFrom(slots)).rejects.toMatchObject({ code: 'unknown' });
		await expect(firstValueFrom(slots)).resolves.toMatchObject([{ id: 'full' }]);
		await expect(firstValueFrom(slots)).rejects.toMatchObject({ code: 'permission-denied' });
	});

	it.each(['document', 'collection'])(
		'defers %s reads, propagates errors and fetches once per subscription',
		async (kind) => {
			const repo = service.collection<Item>('records');
			const document = kind === 'document';
			const stream: Observable<Item | Item[] | undefined> =
				document ? repo.read('one') : repo.readMany();
			const read = document ? sdk.getDoc : sdk.getDocs;
			const failure = new Error(kind + ' failed');
			read.mockRejectedValueOnce(failure)
				.mockResolvedValueOnce(document ? { exists: (): boolean => false } : { docs: [] });
			expect(read).not.toHaveBeenCalled();
			await expect(firstValueFrom(stream)).rejects.toBe(failure);
			await expect(firstValueFrom(stream.pipe(toArray()))).resolves.toEqual([document ? undefined : []]);
			expect(read).toHaveBeenCalledTimes(2);
		},
	);
});
