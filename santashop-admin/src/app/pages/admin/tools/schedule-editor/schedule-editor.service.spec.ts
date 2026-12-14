import * as fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import {
	FireRepoLite,
	IFireRepoCollection,
} from '@santashop/core/admin/firestore';
import { COLLECTION_SCHEMA, DateTimeSlot } from '@santashop/models';
import { of, firstValueFrom } from 'rxjs';
import {
	createFireRepoLiteMock,
	provideProgramYearMock,
} from '../../../../../test-helpers';
import { ScheduleEditorService } from './schedule-editor.service';
import { OwnerOperationsService } from '../owner-operations/owner-operations.service';

describe('ScheduleEditorService', () => {
	let service: ScheduleEditorService;
	let fireRepo: Mocked<FireRepoLite>;
	let collection: Mocked<IFireRepoCollection<DateTimeSlot>>;
	let ownerOperations: Mocked<OwnerOperationsService>;

	beforeEach(() => {
		ownerOperations = {
			preview: vi.fn().mockName('OwnerOperationsService.preview'),
			start: vi.fn().mockName('OwnerOperationsService.start'),
			get: vi.fn().mockName('OwnerOperationsService.get'),
		} as unknown as Mocked<OwnerOperationsService>;
		TestBed.configureTestingModule({
			teardown: { destroyAfterEach: false },
			providers: [
				ScheduleEditorService,
				provideProgramYearMock(2025),
				{ provide: OwnerOperationsService, useValue: ownerOperations },
				{
					provide: FireRepoLite,
					useFactory: createFireRepoLiteMock,
				},
			],
		});

		service = TestBed.inject(ScheduleEditorService);
		fireRepo = TestBed.inject(FireRepoLite) as Mocked<FireRepoLite>;
		collection = fireRepo.collection(
			COLLECTION_SCHEMA.dateTimeSlots,
		) as Mocked<IFireRepoCollection<DateTimeSlot>>;
	});

	it('slots$ should convert timestamp-like values to dates and sort them', async () => {
		// Arrange
		const laterDate = new Date(2025, 11, 12, 11);
		const earlierDate = new Date(2025, 11, 12, 10);
		collection.readMany.mockReturnValue(
			of([
				{
					id: 'later',
					programYear: 2025,
					dateTime: {
						toDate: (): Date => laterDate,
					} as unknown as Date,
					maxSlots: 20,
					enabled: true,
				},
				{
					id: 'earlier',
					programYear: 2025,
					dateTime: earlierDate,
					maxSlots: 20,
					enabled: true,
					slotsReserved: 2,
				},
			]),
		);

		// Act
		const result = await firstValueFrom(service.slots$);

		// Assert
		expect(result.map((slot) => slot.id)).toEqual(['earlier', 'later']);
		expect(result[0].dateTime instanceof Date).toBe(true);
		expect(result[1].dateTime).toEqual(laterDate);
		expect(result[1].slotsReserved).toBe(0);
	});

	it('previewCreateSlots() should send normalized slots to the owner callable', async () => {
		// Arrange
		const existingDate = new Date(2025, 11, 12, 10);
		ownerOperations.preview.mockResolvedValue({
			previewId: 'preview-1',
			operation: 'initialize-schedule',
			projectId: 'test-project',
			programYear: 2025,
			expiresAt: '2026-07-30T12:10:00.000Z',
			confirmationPhrase: 'INITIALIZE SCHEDULE test-project 2025',
			counts: { requestedSlots: 1 },
			seasonRestricted: false,
		});

		// Act
		const result = await service.previewCreateSlots([
			{
				programYear: 2025,
				dateTime: existingDate,
				maxSlots: 30,
				enabled: true,
				slotsReserved: 0,
			},
		]);

		// Assert
		expect(result.previewId).toBe('preview-1');
		expect(ownerOperations.preview).toHaveBeenCalledTimes(1);
		expect(ownerOperations.preview).toHaveBeenCalledWith({
			operation: 'initialize-schedule',
			programYear: 2025,
			slots: [
				{
					programYear: 2025,
					dateTime: existingDate.toISOString(),
					maxSlots: 30,
					enabled: true,
				},
			],
		});
	});

	it('updates exactly the selected slots and only the requested fields', async () => {
		const capacity = fc.integer({ min: 0, max: 1000 });
		const patch = fc.oneof(
			fc.record({ maxSlots: capacity }),
			fc.record({ enabled: fc.boolean() }),
			fc.record({ maxSlots: capacity, enabled: fc.boolean() }),
		);
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 10 }),
				patch,
				async (count, change) => {
					collection.update.mockClear();
					const slots = Array.from({ length: count }, (_, i) => ({
						id: 'slot-' + i,
						programYear: 2025,
						dateTime: new Date(2025, 11, 12, 10 + i),
						enabled: true,
						maxSlots: 20,
						slotsReserved: 4,
						remaining: 16,
						capacityState: 'available',
					}));
					await service.bulkUpdate(slots, change);
					expect(collection.update).toHaveBeenCalledTimes(count);
					for (const { id } of slots)
						expect(collection.update).toHaveBeenCalledWith(
							id,
							{ ...change, lastUpdated: expect.any(Date) },
							true,
						);
				},
			),
			{
				seed: 20261213,
				numRuns: 35,
				examples: [
					[2, { maxSlots: 25, enabled: false }],
					[1, { maxSlots: 0 }],
				],
			},
		);
	});

	it('updateSlotDateTime() should patch only the date/time fields', async () => {
		const current = {
			id: 'slot-1',
			programYear: 2025,
			dateTime: new Date(2025, 11, 12, 10),
			maxSlots: 2,
			slotsReserved: 1,
			enabled: true,
		};
		const nextDateTime = new Date(2025, 11, 13, 14);
		collection.readMany.mockReturnValue(of([current]));

		await service.updateSlotDateTime('slot-1', nextDateTime);

		expect(collection.update).toHaveBeenCalledWith(
			'slot-1',
			{
				dateTime: nextDateTime,
				lastUpdated: expect.any(Date),
			},
			true,
		);
	});

	it('rejects an invalid row before starting any writes in the bulk edit', async () => {
		const first = {
			id: 'first', programYear: 2025, dateTime: new Date(2025, 11, 12), maxSlots: 10, enabled: true,
		};
		for (const invalid of [{ id: '' }, { dateTime: new Date(NaN) }, { maxSlots: -1 }]) {
			await expect(service.bulkUpdate([first, { ...first, id: 'second', ...invalid }], {
				enabled: false,
			})).rejects.toThrow(TypeError);
			expect(collection.update).not.toHaveBeenCalled();
		}
	});

	it('rejects negative and fractional capacities before writing', async () => {
		const slot = {
			id: 'first',
			programYear: 2025,
			dateTime: new Date(2025, 11, 12, 10),
			maxSlots: 10,
			enabled: true,
		};
		const invalid = fc.oneof(
			fc.integer({ max: -1 }),
			fc.nat().map((n) => n + 0.5),
		);
		await fc.assert(
			fc.asyncProperty(invalid, async (maxSlots) => {
				await expect(
					service.bulkUpdate([slot], { maxSlots }),
				).rejects.toThrow(
					'Capacity must be a whole number zero or greater.',
				);
				expect(collection.update).not.toHaveBeenCalled();
			}),
			{ seed: 20261213, numRuns: 30, examples: [[-1], [1.5]] },
		);
	});

	it('updateSlot() should reject duplicate date/time values', async () => {
		// Arrange
		const duplicateDate = new Date(2025, 11, 12, 10);
		collection.readMany.mockReturnValue(
			of([
				{
					id: 'first',
					programYear: 2025,
					dateTime: duplicateDate,
					maxSlots: 20,
					enabled: true,
				},
				{
					id: 'second',
					programYear: 2025,
					dateTime: duplicateDate,
					maxSlots: 20,
					enabled: true,
				},
			]),
		);

		// Act
		const action = service.updateSlot({
			id: 'first',
			programYear: 2025,
			dateTime: duplicateDate,
			maxSlots: 20,
			enabled: true,
		});

		// Assert
		await expect(action).rejects.toThrowError(
			'A schedule already exists for that date and time.',
		);
		expect(collection.update).not.toHaveBeenCalled();
	});

	it('deleteSlot() should delete the requested slot', async () => {
		// Arrange
		const slotId = 'slot-1';

		// Act
		await service.deleteSlot(slotId);

		// Assert
		expect(collection.delete).toHaveBeenCalledTimes(1);

		// Assert
		expect(collection.delete).toHaveBeenCalledWith(slotId);
	});

	it('startCreateSlots() polls the owner operation, refreshes, and returns its result counts', async () => {
		vi.useFakeTimers();
		ownerOperations.start.mockResolvedValue({
			operationId: 'operation-1',
			status: 'queued',
		});
		ownerOperations.get.mockResolvedValue({
			id: 'operation-1',
			status: 'succeeded',
			result: { created: 4, skipped: 2 },
		} as never);
		const refresh = vi.spyOn(service, 'refresh');

		const action = service.startCreateSlots('preview-1', 'CONFIRM');
		await vi.advanceTimersByTimeAsync(500);

		await expect(action).resolves.toEqual({ created: 4, skipped: 2 });
		expect(ownerOperations.start).toHaveBeenCalledWith({
			previewId: 'preview-1',
			confirmationPhrase: 'CONFIRM',
		});
		expect(ownerOperations.get).toHaveBeenCalledWith('operation-1');
		expect(refresh).toHaveBeenCalledOnce();
		vi.useRealTimers();
	});

	it('startCreateSlots() rejects a failed owner operation with its diagnostic message', async () => {
		vi.useFakeTimers();
		ownerOperations.start.mockResolvedValue({
			operationId: 'operation-1',
			status: 'queued',
		});
		ownerOperations.get.mockResolvedValue({
			id: 'operation-1',
			status: 'failed',
			errorMessage: 'Season is closed',
		} as never);

		const action = service.startCreateSlots('preview-1', 'CONFIRM');
		await vi.advanceTimersByTimeAsync(500);

		await expect(action).rejects.toThrow('Season is closed');
		vi.useRealTimers();
	});

	it('updateSlot() validates identifiers and persists a unique valid schedule', async () => {
		const unique = {
			id: 'slot-1',
			programYear: 2025,
			dateTime: new Date(2025, 11, 12, 10),
			maxSlots: 10,
			enabled: true,
		} satisfies DateTimeSlot;
		collection.readMany.mockReturnValue(of([unique]));
		const refresh = vi.spyOn(service, 'refresh');

		await expect(
			service.updateSlot({ ...unique, id: undefined }),
		).rejects.toThrow('Slot id is required.');
		await service.updateSlot(unique);

		expect(collection.update).toHaveBeenCalledWith(
			'slot-1',
			expect.objectContaining({ lastUpdated: expect.any(Date) }),
			true,
		);
		expect(refresh).toHaveBeenCalledOnce();
	});
});
