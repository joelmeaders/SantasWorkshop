import * as fc from 'fast-check';
import * as firebaseFirestore from 'firebase/firestore';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { FIREBASE_FIRESTORE } from '../tokens';

import { FireRepoLite } from './fire-repo-lite.service';

// Use the shared Firestore mock so date helpers in other suites still receive Timestamp.
const sdk: Record<'addDoc' | 'collection' | 'deleteDoc' | 'doc' | 'onSnapshot' | 'query' | 'setDoc', Mock> =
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
				const stop = vi.fn();
				const emit = (value: unknown): void => {
					sdk.onSnapshot.mockImplementationOnce((_, next) => {
						next(value);
						return stop;
					});
				};
				const idField = withId ? 'id' : undefined;
				const expected = withId
					? values
					: values.map(({ name }) => ({ name }));
				emit({ docs });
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
				expect(sdk.onSnapshot).toHaveBeenLastCalledWith(
					query,
					expect.any(Function),
					expect.any(Function),
				);
				for (const [i, doc] of docs.entries()) {
					emit(doc);
					expect(
						await firstValueFrom(repo.read(doc.id, idField)),
					).toEqual(expected[i]);
					expect(sdk.onSnapshot).toHaveBeenLastCalledWith(
						{ id: doc.id },
						expect.any(Function),
						expect.any(Function),
					);
					expect(sdk.doc).toHaveBeenLastCalledWith(
						collection,
						doc.id,
					);
				}
				for (const exists of [true, false]) {
					emit({ exists: () => exists, data: () => undefined });
					expect(
						await firstValueFrom(repo.read('missing', idField)),
					).toBeUndefined();
				}
				expect(stop).toHaveBeenCalledTimes(values.length + 3);
			},
		);
		await fc.assert(check, options);
	});
	it.each(['document', 'collection'])(
		'forwards %s errors and detaches on failure or cancellation',
		async (kind) => {
			const repo = service.collection<Item>('records');
			const stream: Observable<Item | Item[] | undefined> =
				kind === 'document' ? repo.read('one') : repo.readMany();
			const failure = new Error(kind + ' failed');
			const stop = vi.fn();
			sdk.onSnapshot
				.mockImplementationOnce((_, __, error) => {
					error(failure);
					return stop;
				})
				.mockReturnValueOnce(stop);
			await expect(firstValueFrom(stream)).rejects.toBe(failure);
			expect(stop).toHaveBeenCalledOnce();
			const live = stream.subscribe();
			expect(sdk.onSnapshot).toHaveBeenCalledTimes(2);
			expect(stop).toHaveBeenCalledOnce();
			live.unsubscribe();
			expect(stop).toHaveBeenCalledTimes(2);
		},
	);
});
