import { TestBed } from '@angular/core/testing';
import { firstValueFrom, toArray } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIREBASE_FIRESTORE } from '@santashop/core/admin/firestore';
import { getDoc, getDocs } from 'firebase/firestore/lite';
import { ADMIN_FIRESTORE_ROUTE_PROVIDERS } from '../../admin-firestore.providers';
import { AdminReadRepository } from './admin-read-repository.service';

describe('AdminReadRepository', () => {
	beforeEach(() => {
		vi.resetAllMocks();
		TestBed.configureTestingModule({
			providers: [
				...ADMIN_FIRESTORE_ROUTE_PROVIDERS,
				{ provide: FIREBASE_FIRESTORE, useValue: {} },
			],
		});
	});

	it('fetches only on subscription, completes once, and fetches fresh data when requested again', async () => {
		vi.mocked(getDoc)
			.mockResolvedValueOnce({
				exists: () => true,
				id: 'customer',
				data: () => ({ count: 1 }),
			} as never)
			.mockResolvedValueOnce({
				exists: () => true,
				id: 'customer',
				data: () => ({ count: 2 }),
			} as never);
		const read$ = TestBed.inject(AdminReadRepository)
			.collection<{ id: string; count: number }>('stats')
			.read('customer', 'id');
		expect(getDoc).not.toHaveBeenCalled();
		await expect(firstValueFrom(read$.pipe(toArray()))).resolves.toEqual([
			{ id: 'customer', count: 1 },
		]);
		await expect(firstValueFrom(read$.pipe(toArray()))).resolves.toEqual([
			{ id: 'customer', count: 2 },
		]);
		expect(getDoc).toHaveBeenCalledTimes(2);
	});

	it('returns undefined for missing documents and propagates failures for retry', async () => {
		vi.mocked(getDoc)
			.mockRejectedValueOnce(new Error('offline'))
			.mockResolvedValueOnce({ exists: () => false } as never);
		const read$ = TestBed.inject(AdminReadRepository)
			.collection('stats')
			.read('missing');
		await expect(firstValueFrom(read$)).rejects.toThrow('offline');
		await expect(firstValueFrom(read$)).resolves.toBeUndefined();
	});

	it('fetches queries once with optional document IDs and preserves timestamp values', async () => {
		const timestamp = { toDate: (): Date => new Date('2026-12-12') };
		vi.mocked(getDocs).mockResolvedValue({
			docs: [{ id: 'one', data: (): object => ({ timestamp }) }],
		} as never);
		const repository = TestBed.inject(AdminReadRepository).collection<{
			id: string;
			timestamp: unknown;
		}>('staff');
		await expect(
			firstValueFrom(repository.readMany([], 'id').pipe(toArray())),
		).resolves.toEqual([[{ id: 'one', timestamp }]]);
		await expect(firstValueFrom(repository.readMany())).resolves.toEqual([
			{ timestamp },
		]);
	});
});
