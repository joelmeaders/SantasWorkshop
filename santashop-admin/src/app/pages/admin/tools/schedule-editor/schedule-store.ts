import { rxResource } from '@angular/core/rxjs-interop';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { FireRepoLite, IFireRepoCollection, PROGRAM_YEAR, readAppointmentSlots } from '@santashop/core/admin/firestore';
import { COLLECTION_SCHEMA, DateTimeSlot, OwnerOperation, PreviewOwnerOperationResponse } from '@santashop/models';
import { firstValueFrom } from 'rxjs';
import { OWNER_OPERATION_POLL_MS, OwnerOperationsService } from '../owner-operations/owner-operations.service';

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
	private readonly lifecycle = inject(DestroyRef);
	public readonly year = signal(inject(PROGRAM_YEAR));

	// Use the displayed schedule for duplicate checks. Reload after each committed edit.
	public readonly appointments = rxResource({
		params: this.year,
		stream: ({ params }) => readAppointmentSlots(this.fireRepo, params, 'all'),
	});
	public readonly slots = computed(() => this.appointments.hasValue() ? this.appointments.value() : []);

	private collection(): IFireRepoCollection<DateTimeSlot> {
		return this.fireRepo.collection<DateTimeSlot>(COLLECTION_SCHEMA.dateTimeSlots);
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

	public async startCreateSlots(previewId: string, confirmationPhrase: string): Promise<CreateSlotsResult | undefined> {
		const year = this.year();
		const { operationId } = await this.ownerOperations.start({ previewId, confirmationPhrase });
		let operation: OwnerOperation;
		do {
			await new Promise((resolve) => setTimeout(resolve, OWNER_OPERATION_POLL_MS));
			if (this.lifecycle.destroyed || this.year() !== year) return;
			operation = await this.ownerOperations.get(operationId);
		} while (operation.status !== 'succeeded' && operation.status !== 'failed');

		if (this.lifecycle.destroyed || this.year() !== year) return;
		if (operation.status === 'failed') {
			throw new Error(operation.errorMessage ?? 'Schedule initialization failed.');
		}
		this.appointments.reload();
		return {
			created: Number(operation.result?.['created'] ?? 0),
			skipped: Number(operation.result?.['skipped'] ?? 0),
		};
	}

	public async updateSlotDateTime(slotId: string, dateTime: Date): Promise<void> {
		if (!slotId) throw new TypeError('Slot id is required.');
		checkDate(dateTime);
		if (!this.appointments.hasValue()) throw new Error('Schedules are unavailable.');
		if (this.slots().some((slot) => slot.id !== slotId && slot.dateTime.getTime() === dateTime.getTime())) {
			throw new Error('A schedule already exists for that date and time.');
		}
		await this.persistSlotPatch(slotId, { dateTime });
		this.appointments.reload();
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
		if (ids.length) this.appointments.reload();
	}

	private async persistSlotPatch(slotId: string, patch: Partial<DateTimeSlot>): Promise<void> {
		await firstValueFrom(this.collection().update(slotId, { ...patch, lastUpdated: new Date() } as DateTimeSlot, true));
	}

	public async deleteSlot(slotId: string): Promise<void> {
		await firstValueFrom(this.collection().delete(slotId));
		this.appointments.reload();
	}
}
