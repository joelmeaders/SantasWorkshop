import { Injectable, inject } from '@angular/core';
import { FireRepoLite, IFireRepoCollection, PROGRAM_YEAR, timestampToDate } from '@santashop/core/admin/firestore';
import { COLLECTION_SCHEMA, DateTimeSlot, OwnerOperation, PreviewOwnerOperationResponse } from '@santashop/models';
import { where } from 'firebase/firestore';
import { BehaviorSubject, combineLatest, firstValueFrom, map, shareReplay, switchMap } from 'rxjs';
import { OwnerOperationsService } from '../owner-operations/owner-operations.service';

export interface BulkSlotUpdate {
	maxSlots?: number;
	enabled?: boolean;
}

export interface CreateSlotsResult {
	created: number;
	skipped: number;
}

export function checkedCapacity(capacity: number): number {
	if (!Number.isInteger(capacity) || capacity < 0) {
		throw new TypeError('Capacity must be a whole number zero or greater.');
	}
	return capacity;
}

function checkDate(date: Date): void {
	if (!(date instanceof Date) || Number.isNaN(date.valueOf())) {
		throw new TypeError('Schedule date and time must be valid.');
	}
}

@Injectable()
export class ScheduleEditorService {
	private readonly fireRepo = inject(FireRepoLite);
	private readonly ownerOperations = inject(OwnerOperationsService);
	private readonly year = new BehaviorSubject(inject(PROGRAM_YEAR));
	private readonly refreshTrigger = new BehaviorSubject<void>(undefined);
	public readonly year$ = this.year.asObservable().pipe(shareReplay(1));

	public readonly slots$ = combineLatest([this.year, this.refreshTrigger]).pipe(
		switchMap(([year]) => this.collection().readMany([where('programYear', '==', year)], 'id')),
		map((slots) => slots.map((slot) => ({
			...slot, dateTime: timestampToDate(slot.dateTime), slotsReserved: slot.slotsReserved ?? 0,
		})).sort((a, b) => a.dateTime.valueOf() - b.dateTime.valueOf())),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	private collection(): IFireRepoCollection<DateTimeSlot> {
		return this.fireRepo.collection<DateTimeSlot>(COLLECTION_SCHEMA.dateTimeSlots);
	}

	public setYear(year: number): void {
		this.year.next(year);
	}

	public refresh(): void {
		this.refreshTrigger.next();
	}

	public async previewCreateSlots(slots: DateTimeSlot[]): Promise<PreviewOwnerOperationResponse> {
		return this.ownerOperations.preview({
			operation: 'initialize-schedule',
			programYear: slots[0]?.programYear,
			slots: slots.map(({ programYear, dateTime, maxSlots, enabled }) => ({
				programYear, dateTime: dateTime.toISOString(), maxSlots, enabled: enabled ?? true,
			})),
		});
	}

	public async startCreateSlots(previewId: string, confirmationPhrase: string): Promise<CreateSlotsResult> {
		const { operationId } = await this.ownerOperations.start({ previewId, confirmationPhrase });
		let operation: OwnerOperation;
		do {
			await new Promise((resolve) => setTimeout(resolve, 500));
			operation = await this.ownerOperations.get(operationId);
		} while (operation.status !== 'succeeded' && operation.status !== 'failed');

		if (operation.status === 'failed') {
			throw new Error(operation.errorMessage ?? 'Schedule initialization failed.');
		}
		this.refresh();
		return {
			created: Number(operation.result?.['created'] ?? 0),
			skipped: Number(operation.result?.['skipped'] ?? 0),
		};
	}

	public async updateSlot(slot: DateTimeSlot): Promise<void> {
		if (!slot.id) throw new TypeError('Slot id is required.');
		checkDate(slot.dateTime);
		checkedCapacity(slot.maxSlots);
		await this.updateSlotDateTime(slot.id, slot.dateTime);
	}

	public async updateSlotDateTime(slotId: string, dateTime: Date): Promise<void> {
		if (!slotId) throw new TypeError('Slot id is required.');
		checkDate(dateTime);
		const slots = await firstValueFrom(this.slots$);
		if (slots.some((slot) => slot.id !== slotId && slot.dateTime.getTime() === dateTime.getTime())) {
			throw new Error('A schedule already exists for that date and time.');
		}
		await this.persistSlotPatch(slotId, { dateTime });
		this.refresh();
	}

	public async bulkUpdate(slots: DateTimeSlot[], changes: BulkSlotUpdate): Promise<void> {
		// Never send a stale reservation count, date or other unedited value.
		const patch: BulkSlotUpdate = {};
		if (changes.maxSlots !== undefined) patch.maxSlots = checkedCapacity(changes.maxSlots);
		if (changes.enabled !== undefined) patch.enabled = changes.enabled;
		await Promise.all(slots.map(async (slot) => {
			checkDate(slot.dateTime);
			if (patch.maxSlots === undefined) checkedCapacity(slot.maxSlots);
			await this.persistSlotPatch(slot.id, patch);
		}));
		if (slots.length) this.refresh();
	}

	private async persistSlotPatch(slotId: string | undefined, patch: Partial<DateTimeSlot>): Promise<void> {
		if (!slotId) throw new TypeError('Slot id is required.');
		await firstValueFrom(this.collection().update(slotId, { ...patch, lastUpdated: new Date() } as DateTimeSlot, true));
	}

	public async deleteSlot(slotId: string): Promise<void> {
		await firstValueFrom(this.collection().delete(slotId));
		this.refresh();
	}
}
