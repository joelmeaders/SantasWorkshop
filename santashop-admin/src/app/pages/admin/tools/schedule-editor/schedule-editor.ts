import { AlertController } from '@santashop/core/ui';
import { DestroyRef, signal, Injectable, computed, inject } from '@angular/core';
import { FormControl, NonNullableFormBuilder, Validators } from '@angular/forms';
import { StaffAccess, AuthService, PROGRAM_YEAR, shopSchedule } from '@santashop/core/admin/firestore';
import {
	appointmentDays, DateTimeSlot, EVENT_TIME_ZONE, createZonedDate, getZonedDateKey, getZonedDateParts, isClockHour,
} from '@santashop/models';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { confirmAdminAction, presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { buildDateRange, createHourlyScheduleSlots, parseLocalDateInput } from './schedule-generator';
import { BulkSlotUpdate, checkedCapacity, ScheduleStore } from './schedule-store';

interface ScheduleEditorRow extends DateTimeSlot {
	capacityState: 'available' | 'at-capacity' | 'over-capacity';
	remaining: number;
	slotsReserved: number;
}

interface SlotDraft {
	date?: string;
	hour?: number;
}

type CapacityInputValue = string | number | null | undefined;
interface Confirmation {
	password: string;
	phrase: string;
}

@Injectable()
export class ScheduleEditor {
	public readonly language = inject(AdminLanguageService);
	private readonly destroyRef = inject(DestroyRef);
	private readonly schedule = inject(ScheduleStore);
	private readonly alerts = inject(AlertController);
	private readonly defaultProgramYear = inject(PROGRAM_YEAR);
	private readonly authService = inject(AuthService);

	public readonly availableYears = this.buildYearOptions();
	public readonly isOwner = inject(StaffAccess).isOwner;

	public readonly year = this.schedule.year.asReadonly();
	public readonly appointments = this.schedule.appointments;
	public readonly generating = signal(false);
	private readonly status = signal<string | (() => string)>('');
	public readonly statusMessage = computed(() => {
		const text = this.status();
		return typeof text === 'function' ? text() : this.language.text(text);
	});

	private readonly selectedSlotIds = signal<ReadonlySet<string>>(new Set());
	private readonly drafts = signal(new Map<string, SlotDraft>());
	private readonly builder = inject(NonNullableFormBuilder);
	public readonly generatorForm = this.builder.group({
		startDate: ['', Validators.required],
		endDate: ['', Validators.required],
		capacity: [0, [Validators.required, Validators.min(0)]],
		startHour: [10, Validators.required],
		endHour: [14, Validators.required],
	});
	public readonly bulkEditForm = this.builder.group({
		capacity: new FormControl<number | string | null>(null, Validators.min(0)),
		enabled: '',
	});

	public readonly slots = computed(() => this.schedule.slots().map((slot): ScheduleEditorRow => {
		const slotsReserved = slot.slotsReserved ?? 0;
		const remaining = slot.maxSlots - slotsReserved;
		return {
			...slot, slotsReserved, remaining,
			capacityState: remaining < 0 ? 'over-capacity' : remaining === 0 ? 'at-capacity' : 'available',
		};
	}));
	public readonly groupedSlots = computed(() => appointmentDays(this.slots()));

	public readonly selectedCount = computed(() => this.selectedSlotIds().size);
	public readonly hasSelections = computed(() => this.selectedCount() > 0);
	public readonly allLoadedSlotsSelected = computed(() =>
		this.slots().length > 0 && this.slots().every(slot => this.isSelected(slot.id)),
	);

	private isCurrent(year: number): boolean {
		return !this.destroyRef.destroyed && year === this.year();
	}

	public async generateSlots(): Promise<void> {
		const year = this.year();
		const current = (): boolean => this.isOwner() && this.isCurrent(year);
		if (this.generating() || !current()) return;
		if (this.generatorForm.invalid) {
			this.generatorForm.markAllAsTouched();
			return;
		}
		this.generating.set(true);
		const { startDate, endDate, capacity, startHour, endHour } = this.generatorForm.getRawValue();
		try {
			const dates = buildDateRange(parseLocalDateInput(startDate), parseLocalDateInput(endDate));
			const slots = createHourlyScheduleSlots({
				programYear: year, dates,
				capacity: Number(capacity), startHour: Number(startHour), endHour: Number(endHour),
			});
			const preview = await this.schedule.previewCreateSlots(slots);
			if (!current()) return;
			const confirmation = await this.requestOwnerConfirmation(preview.confirmationPhrase);
			if (!confirmation || !current()) return;
			await this.authService.reauthenticate(confirmation.password);
			if (!current()) return;
			const result = await this.schedule.startCreateSlots(preview.previewId, confirmation.phrase);
			if (!current() || !result) return;
			const { created, skipped } = result;
			this.status.set(() => skipped
				? this.language.text('Created {{created}} schedules and skipped {{skipped}} duplicates.', { created, skipped })
				: this.language.text('Created {{created}} schedules.', { created }));
		} catch (error) {
			if (current()) await this.showError('Unable to generate schedules', this.errorMessage(error));
		} finally {
			this.generating.set(false);
		}
	}

	private async requestOwnerConfirmation(confirmationPhrase: string): Promise<Confirmation | undefined> {
		let validation = '';
		const message = (): string => {
			const instructions = this.language.text(
				'This owner-only action is season restricted. Type: {{phrase}}', { phrase: confirmationPhrase },
			);
			return validation ? this.language.text(validation, { v0: instructions }) : instructions;
		};
		const alert = await presentAdminAlert(this.alerts, () => ({
			header: 'Initialize schedules?',
			message: message(),
			inputs: [
				{ name: 'password', type: 'password', placeholder: 'Account password', attributes: { autocomplete: 'current-password' } },
				{ name: 'phrase', type: 'text', placeholder: 'Exact confirmation phrase' },
			],
			buttons: [
				{ text: 'Cancel', role: 'cancel' },
				{
					text: 'Initialize', role: 'confirm',
					handler: (values: Partial<Confirmation>): boolean => {
						if (!values.password?.trim()) validation = 'Enter your account password. {{v0}}';
						else if (values.phrase?.trim() !== confirmationPhrase) validation = 'The confirmation phrase does not match. {{v0}}';
						else return true;
						alert.message = message();
						return false;
					},
				},
			],
		}));
		const { data, role } = await alert.onDidDismiss<{ values?: Partial<Confirmation> }>();
		const password = data?.values?.password;
		const phrase = data?.values?.phrase?.trim();
		if (role !== 'confirm' || !password?.trim() || phrase !== confirmationPhrase) return undefined;
		return { password, phrase };
	}

	public async applyBulkEdit(): Promise<void> {
		const slots = this.editableSlots();
		if (!slots.length) {
			return this.showError('No schedules selected', 'Select one or more rows before applying a bulk edit.');
		}
		const { capacity, enabled } = this.bulkEditForm.getRawValue();
		const changes: BulkSlotUpdate = {};
		if (capacity !== '' && capacity != null) {
			try {
				changes.maxSlots = checkedCapacity(Number(capacity));
			} catch (error) {
				return this.showError('Invalid capacity', this.errorMessage(error));
			}
		}
		if (enabled === 'enabled' || enabled === 'disabled') changes.enabled = enabled === 'enabled';
		if (changes.maxSlots === undefined && changes.enabled === undefined) {
			return this.showError('Nothing to update', 'Choose a capacity or enabled state to apply.');
		}
		const saved = await this.saveChanges(slots, changes, () =>
			this.language.text('Updated {{v0}} selected schedules.', { v0: slots.length }),
		);
		if (saved) this.bulkEditForm.patchValue({ capacity: null, enabled: '' });
	}

	public changeYear(year: number): void {
		this.clearSelection();
		this.drafts.set(new Map());
		this.status.set('');
		this.schedule.year.set(year);
	}

	public isSelected(slotId?: string): boolean {
		return !!slotId && this.selectedSlotIds().has(slotId);
	}

	public toggleSelection(slotId: string | undefined, checked: boolean): void {
		if (!slotId) return;
		const next = new Set(this.selectedSlotIds());
		if (checked) next.add(slotId);
		else next.delete(slotId);
		this.selectedSlotIds.set(next);
	}

	public clearSelection(): void {
		this.selectedSlotIds.set(new Set());
	}

	public toggleAllLoadedSlots(): void {
		if (this.allLoadedSlotsSelected()) this.clearSelection();
		else this.selectedSlotIds.set(new Set(this.slots().flatMap(slot => slot.id ? [slot.id] : [])));
	}

	public setSlotDateDraft(slotId: string | undefined, value: string): void {
		if (!slotId) return;
		this.setDraft(slotId, { ...this.drafts().get(slotId), date: value || undefined });
	}

	public setSlotHourDraft(slotId: string | undefined, value: CapacityInputValue): void {
		if (!slotId) return;
		const hour = value === '' || value == null ? Number.NaN : Number(value);
		this.setDraft(slotId, { ...this.drafts().get(slotId), hour: isClockHour(hour) ? hour : undefined });
	}

	private setDraft(id: string, draft?: SlotDraft): void {
		const drafts = new Map(this.drafts());
		if (draft) drafts.set(id, draft);
		else drafts.delete(id);
		this.drafts.set(drafts);
	}

	private editableSlots(row?: ScheduleEditorRow): ScheduleEditorRow[] {
		if (row && (this.selectedCount() <= 1 || !this.isSelected(row.id))) return [row];
		return this.slots().filter((slot) => this.isSelected(slot.id));
	}

	private async saveChanges(slots: ScheduleEditorRow[], changes: BulkSlotUpdate, status: () => string): Promise<boolean> {
		const year = this.year();
		try {
			await this.schedule.bulkUpdate(slots, changes);
			if (!this.isCurrent(year)) return false;
			this.status.set(status);
			return true;
		} catch (error) {
			if (this.isCurrent(year)) await this.showError('Unable to update schedules', this.errorMessage(error));
			return false;
		}
	}

	public async updateCapacity(slot: ScheduleEditorRow, value: CapacityInputValue): Promise<void> {
		if (value === '' || value == null) return this.showError('Invalid capacity', 'Capacity is required.');
		let maxSlots: number;
		try {
			maxSlots = checkedCapacity(Number(value));
		} catch (error) {
			return this.showError('Invalid capacity', this.errorMessage(error));
		}
		const slots = this.editableSlots(slot);
		await this.saveChanges(slots, { maxSlots }, () =>
			this.language.text('Updated capacity on {{v0}} schedule{{v1}}.', {
				v0: slots.length, v1: slots.length === 1 ? '' : 's',
			}),
		);
	}

	public async updateEnabled(slot: ScheduleEditorRow, enabled: boolean): Promise<void> {
		const slots = this.editableSlots(slot);
		await this.saveChanges(slots, { enabled }, () =>
			this.language.text('{{v0}} {{v1}} schedule{{v2}}.', {
				v0: this.language.text(enabled ? 'Enabled' : 'Disabled'),
				v1: slots.length, v2: slots.length === 1 ? '' : 's',
			}),
		);
	}

	public async saveSlotDateTime(slot: ScheduleEditorRow): Promise<void> {
		if (!slot.id) return;
		const year = this.year();
		const draft = this.drafts().get(slot.id);
		try {
			const dateTime = createZonedDate(this.getSlotDraftDate(slot), this.getSlotDraftHour(slot));
			await this.schedule.updateSlotDateTime(slot.id, dateTime);
			if (!this.isCurrent(year)) return;
			if (this.drafts().get(slot.id) === draft) this.setDraft(slot.id);
			this.status.set('Updated schedule time slot.');
		} catch (error) {
			if (this.isCurrent(year)) await this.showError('Unable to update schedule time slot', this.errorMessage(error));
		}
	}

	public async confirmDelete(slot: ScheduleEditorRow): Promise<void> {
		const { id, dateTime, slotsReserved = 0 } = slot;
		if (!id) return;
		const year = this.year();
		const confirmed = await confirmAdminAction(this.alerts, () => ({
			header: 'Delete schedule?',
			subHeader: this.language.text('{{v0}} {{v1}}', {
				v0: dateTime.toLocaleDateString(this.language.locale(), { timeZone: EVENT_TIME_ZONE }),
				v1: this.formatHour(getZonedDateParts(dateTime).hour),
			}),
			message: slotsReserved > 0
				? this.language.text('This slot already has {{count}} reservations. Deleting it cannot be undone.', { count: slotsReserved })
				: this.language.text('Deleting this schedule cannot be undone.'),
		}), 'Delete', 'destructive');
		if (!confirmed || !this.isCurrent(year)) return;
		try {
			await this.schedule.deleteSlot(id);
			if (!this.isCurrent(year)) return;
			this.setDraft(id);
			this.toggleSelection(id, false);
			this.status.set('Schedule deleted.');
		} catch (error) {
			if (this.isCurrent(year)) await this.showError('Unable to delete schedule', this.errorMessage(error));
		}
	}

	private buildYearOptions(): number[] {
		const years = [...shopSchedule.map((schedule) => schedule.year), this.defaultProgramYear, new Date().getFullYear()];
		return [...new Set(years)].sort((a, b) => b - a);
	}

	private async showError(header: string, message: string): Promise<void> {
		await presentAdminAlert(this.alerts, () => ({ header, message, buttons: ['OK'] }));
	}

	private errorMessage(error: unknown): string {
		if (error instanceof Error) return error.message;
		return typeof error === 'string' ? error : 'An unexpected error occurred.';
	}

	private readonly hourFormat = computed(() => new Intl.DateTimeFormat(this.language.locale(), {
		hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
	}));

	public formatHour(hour: number): string {
		return this.hourFormat().format(Date.UTC(2000, 0, 1, hour));
	}

	public countSelectedSlots(slots: ScheduleEditorRow[]): number {
		return slots.filter((slot) => this.isSelected(slot.id)).length;
	}

	public getSlotDraftDate(slot: ScheduleEditorRow): string {
		return (slot.id ? this.drafts().get(slot.id)?.date : undefined) ?? getZonedDateKey(slot.dateTime);
	}

	public getSlotDraftHour(slot: ScheduleEditorRow): number {
		return (slot.id ? this.drafts().get(slot.id)?.hour : undefined) ?? getZonedDateParts(slot.dateTime).hour;
	}
}
