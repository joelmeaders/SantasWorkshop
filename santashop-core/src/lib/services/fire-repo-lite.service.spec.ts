import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of, firstValueFrom } from 'rxjs';
import type { DocumentReference, Query } from 'firebase/firestore';
import { Registration } from '../../../../santashop-models/src';
import { FireRepoLite } from './fire-repo-lite.service';
import { FirestoreWrapper } from './_firestore-wrapper';

vi.mock('firebase/firestore', () => ({
	addDoc: vi.fn(),
	collection: vi.fn(),
	deleteDoc: vi.fn(),
	doc: vi.fn(),
	onSnapshot: vi.fn(),
	query: vi.fn(),
	setDoc: vi.fn(),
	Timestamp: class {
		public static readonly fromDate = vi.fn((date: Date) => ({
			toDate: (): Date => date,
		}));
	},
}));

describe('FireRepoLite', () => {
	let service: FireRepoLite;
	let firestoreWrapper: Mocked<FirestoreWrapper>;

	const mockData = { uid: '12345' } as Registration;
	const collectionReference = { path: 'registrations' } as any;
	const documentReference = {
		id: '12345',
		withConverter: vi
			.fn()
			.mockName('withConverter')
			.mockImplementation(() => documentReference),
	} as unknown as DocumentReference<Registration>;
	const queryReference = {} as Query<Registration>;

	beforeEach(() => {
		TestBed.configureTestingModule({
			teardown: { destroyAfterEach: false },
			providers: [
				{
					provide: FirestoreWrapper,
					useValue: {
						collection: vi.fn().mockName('frb.collection'),
						collectionQuery: vi
							.fn()
							.mockName('frb.collectionQuery'),
						doc: vi.fn().mockName('frb.doc'),
						docData: vi.fn().mockName('frb.docData'),
						query: vi.fn().mockName('frb.query'),
						addDoc: vi.fn().mockName('frb.addDoc'),
						setDoc: vi.fn().mockName('frb.setDoc'),
						deleteDoc: vi.fn().mockName('frb.deleteDoc'),
					},
				},
			],
		});

		service = TestBed.inject(FireRepoLite);
		firestoreWrapper = TestBed.inject(
			FirestoreWrapper,
		) as Mocked<FirestoreWrapper>;

		firestoreWrapper.collection.mockReturnValue(collectionReference);
		firestoreWrapper.doc.mockReturnValue(documentReference);
		firestoreWrapper.query.mockReturnValue(queryReference);
	});

	it('randomId(): should make expected call', () => {
		// Act
		const value = service.randomId();

		// Assert
		expect(value).toEqual('12345');
		expect(firestoreWrapper.collection).toHaveBeenCalledTimes(1);
		expect(firestoreWrapper.collection).toHaveBeenCalledWith('_');
		expect(firestoreWrapper.doc).toHaveBeenCalledWith(collectionReference);
	});

	it('readMany<T>(): should make expected call', async () => {
		firestoreWrapper.collectionQuery.mockReturnValue(of([mockData]));

		// Act
		const value = await firstValueFrom(
			service
				.collection<Registration>('registrations')
				.readMany(undefined, 'uid'),
		);

		// Assert
		expect(value).toEqual([mockData]);
		expect(firestoreWrapper.query).toHaveBeenCalledWith(
			collectionReference,
		);
		expect(firestoreWrapper.collectionQuery).toHaveBeenCalledWith(
			queryReference,
			'uid' as any,
		);
	});

	it('add<T>(): should make expected call', async () => {
		firestoreWrapper.addDoc.mockResolvedValue(documentReference);

		// Act
		const value = await firstValueFrom(
			service.collection<Registration>('registrations').add(mockData),
		);

		// Assert
		expect(value).toEqual(documentReference);
		expect(firestoreWrapper.addDoc).toHaveBeenCalledTimes(1);
		expect(firestoreWrapper.addDoc).toHaveBeenCalledWith(
			collectionReference,
			mockData,
		);
	});

	it('addById<T>(): should make expected call', async () => {
		firestoreWrapper.setDoc.mockResolvedValue(undefined);

		// Act
		const value = await firstValueFrom(
			service
				.collection<Registration>('registrations')
				.addById('12345', mockData),
		);

		// Assert
		expect(value).toEqual(documentReference);
		expect(firestoreWrapper.setDoc).toHaveBeenCalledTimes(1);
		expect(firestoreWrapper.setDoc).toHaveBeenCalledWith(
			documentReference,
			mockData,
		);
	});

	it('delete(): should make expected call', async () => {
		firestoreWrapper.deleteDoc.mockResolvedValue(undefined);

		// Act
		await firstValueFrom(
			service.collection<Registration>('registrations').delete('12345'),
		);

		// Assert
		expect(firestoreWrapper.deleteDoc).toHaveBeenCalledTimes(1);

		// Assert
		expect(firestoreWrapper.deleteDoc).toHaveBeenCalledWith(
			documentReference,
		);
	});

	it('preserves arbitrary collection paths, document IDs and update semantics', async () => {
		const identifier = fc
			.integer({ min: 1, max: 100000 })
			.map((value) => 'id-' + value);
		await fc.assert(
			fc.asyncProperty(
				identifier,
				identifier,
				fc.boolean(),
				async (path, id, merge) => {
					vi.clearAllMocks();
					const value = { uid: id } as Registration;
					firestoreWrapper.docData.mockReturnValue(of(value));
					firestoreWrapper.setDoc.mockResolvedValue(undefined);
					const collection = service.collection<Registration>(path);
					expect(collection.collectionPathName).toBe(path);
					expect(
						await firstValueFrom(collection.read(id, 'uid')),
					).toBe(value);
					expect(firestoreWrapper.collection).toHaveBeenCalledWith(
						path,
					);
					expect(firestoreWrapper.doc).toHaveBeenCalledWith(
						collectionReference,
						id,
					);
					expect(firestoreWrapper.docData).toHaveBeenCalledWith(
						documentReference,
						{ idField: 'uid' },
					);
					expect(
						await firstValueFrom(
							collection.update(id, value, merge),
						),
					).toBe(documentReference);
					expect(
						firestoreWrapper.setDoc,
					).toHaveBeenCalledExactlyOnceWith(
						documentReference,
						value,
						{ merge },
					);
				},
			),
			{
				seed: 20261210,
				numRuns: 40,
				examples: [
					['registrations', '12345', true],
					['registrations', '12345', false],
				],
			},
		);
	});
});
