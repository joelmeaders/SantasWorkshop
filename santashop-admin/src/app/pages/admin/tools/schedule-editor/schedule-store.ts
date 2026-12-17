import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { signal, computed, Injectable, inject } from '@angular/core';
import { FireRepoLite, IFireRepoCollection, PROGRAM_YEAR, watchAppointmentSlots } from '@santashop/core/admin/firestore';
import { COLLECTION_SCHEMA, DateTimeSlot, OwnerOperation, PreviewOwnerOperationResponse } from '@santashop/models';
import { switchAll, firstValueFrom, map, shareReplay } from 'rxjs';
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
export class ScheduleStore {
	private readonly fireRepo = inject(FireRepoLite);
	private readonly ownerOperations = inject(OwnerOperationsService);
	private readonly programYear = signal(inject(PROGRAM_YEAR), { equal: () => false });
	public readonly year = this.programYear.asReadonly();

	// The table and duplicate-time check share the same live snapshot for this year.
	private readonly feed = computed(() => {
		const year = this.year();
		return watchAppointmentSlots(this.fireRepo, year, 'all').pipe(
			map(slots => ({ year, slots: slots.map(slot => ({ ...slot, slotsReserved: slot.slotsReserved ?? 0 })) })),
			shareReplay({ bufferSize: 1, refCount: true }),
		);
	});
	private readonly snapshot = toSignal(toObservable(this.feed).pipe(switchAll()));
	public readonly slots = computed(() => {
		const data = this.snapshot();
		return data?.year === this.year() ? data.slots : [];
	});

	private collection(): IFireRepoCollection<DateTimeSlot> {
		return this.fireRepo.collection<DateTimeSlot>(COLLECTION_SCHEMA.dateTimeSlots);
	}

	public setYear(year: number): void {
		this.programYear.set(year);
	}

	public refresh(): void {
		this.programYear.set(this.year());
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
		const { slots, year } = await firstValueFrom(this.feed());
		if (year !== this.year()) return;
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
		const ids = slots.map(({ id, dateTime, maxSlots }) => {
			if (!id) throw new TypeError('Slot id is required.');
			checkDate(dateTime);
			if (patch.maxSlots === undefined) checkedCapacity(maxSlots);
			return id;
		});
		await Promise.all(ids.map((id) => this.persistSlotPatch(id, patch)));
		if (slots.length) this.refresh();
	}

	private async persistSlotPatch(slotId: string, patch: Partial<DateTimeSlot>): Promise<void> {
		await firstValueFrom(this.collection().update(slotId, { ...patch, lastUpdated: new Date() } as DateTimeSlot, true));
	}

	public async deleteSlot(slotId: string): Promise<void> {
		await firstValueFrom(this.collection().delete(slotId));
		this.refresh();
	}
}
