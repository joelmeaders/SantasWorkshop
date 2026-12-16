import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService, PROGRAM_YEAR, shopSchedule } from '@santashop/core/admin/firestore';
import {
	appointmentDays, DateTimeSlot, EVENT_TIME_ZONE, createZonedDate, getZonedDateKey, getZonedDateParts, isClockHour,
} from '@santashop/models';
import {
	AlertController, IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
	IonCheckbox, IonContent, IonIcon, IonInput, IonItem, IonNote, IonSelect, IonSelectOption, IonToggle,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
	addCircleOutline, calendarOutline, createOutline, saveOutline, removeCircleOutline, trashOutline,
} from 'ionicons/icons';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTimeSlotPipe } from '../../../../shared/preferences/admin-time-slot.pipe';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { buildDateRange, createHourlyScheduleSlots, parseLocalDateInput } from './schedule-generator';
import { BulkSlotUpdate, checkedCapacity, ScheduleEditorService } from './schedule-editor.service';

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

function inputValue(event: Event): CapacityInputValue {
	return (event as CustomEvent<{ value?: CapacityInputValue }>).detail.value;
}

function isChecked(event: Event): boolean {
	return (event as CustomEvent<{ checked: boolean }>).detail.checked;
}

@Component({
	selector: 'admin-schedule-editor',
	templateUrl: './schedule-editor.page.html',
	styleUrls: ['./schedule-editor.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [ScheduleEditorService],
	imports: [
		AdminDatePipe, AdminTextPipe, HeaderComponent, FormsModule, ReactiveFormsModule, AdminTimeSlotPipe, NgTemplateOutlet,
		IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle, IonCheckbox, IonContent,
		IonIcon, IonInput, IonItem, IonNote, IonSelect, IonSelectOption, IonToggle,
	],
})
export class ScheduleEditorPage {
	public readonly language = inject(AdminLanguageService);
	private readonly scheduleEditorService = inject(ScheduleEditorService);
	private readonly alerts = inject(AlertController);
	private readonly defaultProgramYear = inject(PROGRAM_YEAR);
	private readonly authService = inject(AuthService);

	public readonly availableYears = this.buildYearOptions();
	public readonly isOwner = toSignal(this.authService.isOwner$, { initialValue: false });
	public readonly hourOptions = Array.from({ length: 24 }, (_, hour) => hour);

	public year = this.defaultProgramYear;
	private status: string | (() => string) = '';
	public get statusMessage(): string {
		return typeof this.status === 'function' ? this.status() : this.language.text(this.status);
	}

	public selectedSlotIds = new Set<string>();
	private readonly drafts = new Map<string, SlotDraft>();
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

	private readonly source = toSignal(this.scheduleEditorService.slots$, { initialValue: [] });
	public readonly slots = computed(() => this.source().map((slot): ScheduleEditorRow => {
		const slotsReserved = slot.slotsReserved ?? 0;
		const remaining = slot.maxSlots - slotsReserved;
		return {
			...slot, slotsReserved, remaining,
			capacityState: remaining < 0 ? 'over-capacity' : remaining === 0 ? 'at-capacity' : 'available',
		};
	}));
	public readonly groupedSlots = computed(() => appointmentDays(this.slots()));
	protected readonly boundaries = [
		{ date: 'startDate', dateId: 'generateStartDate', dateLabel: 'Start date',
			hour: 'startHour', hourId: 'generateStartHour', hourLabel: 'Start hour' },
		{ date: 'endDate', dateId: 'generateEndDate', dateLabel: 'End date',
			hour: 'endHour', hourId: 'generateEndHour', hourLabel: 'End hour' },
	];

	constructor() {
		addIcons({ calendarOutline, addCircleOutline, createOutline, saveOutline, removeCircleOutline, trashOutline });
	}

	public get selectedCount(): number {
		return this.selectedSlotIds.size;
	}

	public get hasSelections(): boolean {
		return this.selectedCount > 0;
	}

	public get allLoadedSlotsSelected(): boolean {
		return this.slots().length > 0 && this.slots().every((slot) => this.isSelected(slot.id));
	}

	public async generateSlots(): Promise<void> {
		if (this.generatorForm.invalid) {
			this.generatorForm.markAllAsTouched();
			return;
		}
		const { startDate, endDate, capacity, startHour, endHour } = this.generatorForm.getRawValue();
		try {
			const dates = buildDateRange(parseLocalDateInput(startDate), parseLocalDateInput(endDate));
			const slots = createHourlyScheduleSlots({
				programYear: this.year, dates,
				capacity: Number(capacity), startHour: Number(startHour), endHour: Number(endHour),
			});
			const preview = await this.scheduleEditorService.previewCreateSlots(slots);
			const confirmation = await this.requestOwnerConfirmation(preview.confirmationPhrase);
			if (!confirmation) return;
			await this.authService.reauthenticate(confirmation.password);
			const { created, skipped } = await this.scheduleEditorService.startCreateSlots(preview.previewId, confirmation.phrase);
			this.status = (): string => skipped
				? this.language.text('Created {{created}} schedules and skipped {{skipped}} duplicates.', { created, skipped })
				: this.language.text('Created {{created}} schedules.', { created });
		} catch (error) {
			await this.showError('Unable to generate schedules', this.errorMessage(error));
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
		const password = data?.values?.password?.trim();
		const phrase = data?.values?.phrase?.trim();
		if (role !== 'confirm' || !password || phrase !== confirmationPhrase) return undefined;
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

	public onYearChange(): void {
		this.clearSelection();
		this.status = '';
		this.scheduleEditorService.setYear(this.year);
	}

	public isSelected(slotId?: string): boolean {
		return !!slotId && this.selectedSlotIds.has(slotId);
	}

	public toggleSelection(slotId: string | undefined, event: Event): void {
		if (!slotId) return;
		const next = new Set(this.selectedSlotIds);
		if (isChecked(event)) next.add(slotId);
		else next.delete(slotId);
		this.selectedSlotIds = next;
	}

	public clearSelection(): void {
		this.selectedSlotIds = new Set<string>();
	}

	public toggleAllLoadedSlots(): void {
		if (this.allLoadedSlotsSelected) this.clearSelection();
		else this.selectedSlotIds = new Set(this.slots().flatMap((slot) => slot.id ? [slot.id] : []));
	}

	public setSlotDateDraft(slotId: string | undefined, event: Event): void {
		if (!slotId) return;
		const value = inputValue(event);
		this.drafts.set(slotId, { ...this.drafts.get(slotId), date: value ? String(value) : undefined });
	}

	public setSlotHourDraft(slotId: string | undefined, event: Event): void {
		if (!slotId) return;
		const value = inputValue(event);
		const hour = value === '' || value == null ? Number.NaN : Number(value);
		this.drafts.set(slotId, { ...this.drafts.get(slotId), hour: isClockHour(hour) ? hour : undefined });
	}

	private editableSlots(row?: ScheduleEditorRow): ScheduleEditorRow[] {
		if (row && (this.selectedCount <= 1 || !this.isSelected(row.id))) return [row];
		return this.slots().filter((slot) => this.isSelected(slot.id));
	}

	private async saveChanges(slots: ScheduleEditorRow[], changes: BulkSlotUpdate, status: () => string): Promise<boolean> {
		try {
			await this.scheduleEditorService.bulkUpdate(slots, changes);
			this.status = status;
			return true;
		} catch (error) {
			await this.showError('Unable to update schedules', this.errorMessage(error));
			return false;
		}
	}

	public async updateCapacity(slot: ScheduleEditorRow, event: Event): Promise<void> {
		const value = inputValue(event);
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

	public async updateEnabled(slot: ScheduleEditorRow, event: Event): Promise<void> {
		const enabled = isChecked(event);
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
		const draft = this.drafts.get(slot.id);
		try {
			const dateTime = createZonedDate(this.getSlotDraftDate(slot), this.getSlotDraftHour(slot));
			await this.scheduleEditorService.updateSlotDateTime(slot.id, dateTime);
			if (this.drafts.get(slot.id) === draft) this.drafts.delete(slot.id);
			this.status = 'Updated schedule time slot.';
		} catch (error) {
			await this.showError('Unable to update schedule time slot', this.errorMessage(error));
		}
	}

	public async confirmDelete(slot: ScheduleEditorRow): Promise<void> {
		const { id, dateTime, slotsReserved = 0 } = slot;
		if (!id) return;
		await presentAdminAlert(this.alerts, () => ({
			header: 'Delete schedule?',
			subHeader: this.language.text('{{v0}} {{v1}}', {
				v0: dateTime.toLocaleDateString(this.language.locale(), { timeZone: EVENT_TIME_ZONE }),
				v1: this.formatHour(getZonedDateParts(dateTime).hour),
			}),
			message: slotsReserved > 0
				? this.language.text('This slot already has {{count}} reservations. Deleting it cannot be undone.', { count: slotsReserved })
				: this.language.text('Deleting this schedule cannot be undone.'),
			buttons: [
				{ text: 'Cancel', role: 'cancel' },
				{
					text: 'Delete', role: 'destructive',
					handler: async (): Promise<void> => {
						try {
							await this.scheduleEditorService.deleteSlot(id);
							this.drafts.delete(id);
							this.selectedSlotIds = new Set([...this.selectedSlotIds].filter((key) => key !== id));
							this.status = 'Schedule deleted.';
						} catch (error) {
							await this.showError('Unable to delete schedule', this.errorMessage(error));
						}
					},
				},
			],
		}));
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
		return (slot.id ? this.drafts.get(slot.id)?.date : undefined) ?? getZonedDateKey(slot.dateTime);
	}

	public getSlotDraftHour(slot: ScheduleEditorRow): number {
		return (slot.id ? this.drafts.get(slot.id)?.hour : undefined) ?? getZonedDateParts(slot.dateTime).hour;
	}
}
