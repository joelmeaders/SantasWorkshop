import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule, ReactiveFormsModule, UntypedFormControl, UntypedFormGroup, Validators } from '@angular/forms';
import { AuthService, PROGRAM_YEAR, shopSchedule } from '@santashop/core/admin/firestore';
import { DateTimeSlot, EVENT_TIME_ZONE, createZonedDate, getZonedDateKey, getZonedDateParts } from '@santashop/models';
import {
	AlertController, IonBadge, IonButton, IonCard, IonCardContent, IonCardHeader, IonCardTitle,
	IonCheckbox, IonContent, IonIcon, IonInput, IonItem, IonNote, IonSelect, IonSelectOption, IonToggle,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
	addCircleOutline, calendarOutline, createOutline, saveOutline, removeCircleOutline, trashOutline,
} from 'ionicons/icons';
import { firstValueFrom, map, shareReplay } from 'rxjs';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { groupByDay } from '../../../../shared/helpers/schedule';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTimeSlotPipe } from '../../../../shared/preferences/admin-time-slot.pipe';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { createAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { buildDateRange, createHourlyScheduleSlots, parseLocalDateInput } from './schedule-generator';
import { BulkSlotUpdate, checkedCapacity, ScheduleEditorService } from './schedule-editor.service';

interface ScheduleEditorRow extends DateTimeSlot {
	capacityState: 'available' | 'at-capacity' | 'over-capacity';
	remaining: number;
	slotsReserved: number;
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
	public readonly isOwner = toSignal(this.authService.isOwner$, {
		initialValue: false,
	});
	public readonly hourOptions = Array.from({ length: 24 }, (_, hour) => hour);

	public year = this.defaultProgramYear;
	private statusSource: string | (() => string) = '';
	public get statusMessage(): string {
		return this.language.text(
			typeof this.statusSource === 'function'
				? this.statusSource()
				: this.statusSource,
		);
	}
	public set statusMessage(value: string | (() => string)) {
		this.statusSource = value;
	}
	public selectedSlotIds = new Set<string>();
	private readonly slotDateDrafts = new Map<string, string>();
	private readonly slotHourDrafts = new Map<string, number>();

	public readonly generatorForm = new UntypedFormGroup({
		startDate: new UntypedFormControl('', Validators.required),
		endDate: new UntypedFormControl('', Validators.required),
		capacity: new UntypedFormControl(0, [
			Validators.required,
			Validators.min(0),
		]),
		startHour: new UntypedFormControl(10, Validators.required),
		endHour: new UntypedFormControl(14, Validators.required),
	});

	public readonly bulkEditForm = new UntypedFormGroup({
		capacity: new UntypedFormControl(null, [Validators.min(0)]),
		enabled: new UntypedFormControl(''),
	});

	private readonly slots$ = this.scheduleEditorService.slots$.pipe(
		map((slots) => slots.map((slot): ScheduleEditorRow => {
			const slotsReserved = slot.slotsReserved ?? 0;
			const remaining = slot.maxSlots - slotsReserved;
			return {
				...slot, slotsReserved, remaining,
				capacityState: remaining < 0 ? 'over-capacity' : remaining === 0 ? 'at-capacity' : 'available',
			};
		})),
		shareReplay({ bufferSize: 1, refCount: true }),
	);
	public readonly slots = toSignal(this.slots$, { initialValue: [] });
	public readonly groupedSlots = computed(() => {
		const groups = groupByDay(this.slots(), (slot) => getZonedDateKey(slot.dateTime));
		return Array.from(groups, ([dateKey, slots]) => ({ dateKey, slots }));
	});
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

	public get totalSlotCount(): number {
		return this.slots().length;
	}

	public get allLoadedSlotsSelected(): boolean {
		return this.hasSelections && this.selectedCount === this.totalSlotCount;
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
			this.statusMessage = (): string => skipped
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
		const alert = await createAdminAlert(this.alerts, () => ({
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
		await alert.present();
		const { data, role } = await alert.onDidDismiss<{ values?: Partial<Confirmation> }>();
		const password = data?.values?.password?.trim();
		const phrase = data?.values?.phrase?.trim();
		if (role !== 'confirm' || !password || phrase !== confirmationPhrase) return undefined;
		return { password, phrase };
	}

	public async applyBulkEdit(): Promise<void> {
		if (!this.hasSelections) {
			return this.showError('No schedules selected', 'Select one or more rows before applying a bulk edit.');
		}
		const slots = await this.editableSlots();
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
		this.statusMessage = '';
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
		if (value) this.slotDateDrafts.set(slotId, String(value));
		else this.slotDateDrafts.delete(slotId);
	}

	public setSlotHourDraft(slotId: string | undefined, event: Event): void {
		if (!slotId) return;
		const value = inputValue(event);
		const hour = value === '' || value == null ? NaN : Number(value);
		if (Number.isInteger(hour) && hour >= 0 && hour <= 23) this.slotHourDrafts.set(slotId, hour);
		else this.slotHourDrafts.delete(slotId);
	}

	private async editableSlots(row?: ScheduleEditorRow): Promise<ScheduleEditorRow[]> {
		if (row && (this.selectedCount <= 1 || !this.isSelected(row.id))) return [row];
		const slots = await firstValueFrom(this.slots$);
		return slots.filter((slot) => this.isSelected(slot.id));
	}

	private async saveChanges(slots: ScheduleEditorRow[], changes: BulkSlotUpdate, status: () => string): Promise<boolean> {
		try {
			await this.scheduleEditorService.bulkUpdate(slots, changes);
			this.statusMessage = status;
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
		const slots = await this.editableSlots(slot);
		await this.saveChanges(slots, { maxSlots }, () =>
			this.language.text('Updated capacity on {{v0}} schedule{{v1}}.', {
				v0: slots.length, v1: slots.length === 1 ? '' : 's',
			}),
		);
	}

	public async updateEnabled(slot: ScheduleEditorRow, event: Event): Promise<void> {
		const enabled = isChecked(event);
		const slots = await this.editableSlots(slot);
		await this.saveChanges(slots, { enabled }, () =>
			this.language.text('{{v0}} {{v1}} schedule{{v2}}.', {
				v0: this.language.text(enabled ? 'Enabled' : 'Disabled'),
				v1: slots.length, v2: slots.length === 1 ? '' : 's',
			}),
		);
	}

	public async saveSlotDateTime(slot: ScheduleEditorRow): Promise<void> {
		if (!slot.id) return;
		const hour = this.getSlotDraftHour(slot);
		if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
			return this.showError('Invalid time', 'Hour must be between 0 and 23.');
		}
		try {
			const dateTime = createZonedDate(this.getSlotDraftDate(slot), hour);
			await this.scheduleEditorService.updateSlotDateTime(slot.id, dateTime);
			this.slotDateDrafts.delete(slot.id);
			this.slotHourDrafts.delete(slot.id);
			this.statusMessage = 'Updated schedule time slot.';
		} catch (error) {
			await this.showError('Unable to update schedule time slot', this.errorMessage(error));
		}
	}

	public async confirmDelete(slot: ScheduleEditorRow): Promise<void> {
		const { id, dateTime, slotsReserved = 0 } = slot;
		if (!id) return;
		const alert = await createAdminAlert(this.alerts, () => ({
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
							this.selectedSlotIds = new Set([...this.selectedSlotIds].filter((key) => key !== id));
							this.statusMessage = 'Schedule deleted.';
						} catch (error) {
							await this.showError('Unable to delete schedule', this.errorMessage(error));
						}
					},
				},
			],
		}));
		await alert.present();
	}

	private buildYearOptions(): number[] {
		const years = [...shopSchedule.map((schedule) => schedule.year), this.defaultProgramYear, new Date().getFullYear()];
		return [...new Set(years)].sort((a, b) => b - a);
	}

	private async showError(header: string, message: string): Promise<void> {
		const alert = await createAdminAlert(this.alerts, () => ({ header, message, buttons: ['OK'] }));
		await alert.present();
	}

	private errorMessage(error: unknown): string {
		if (error instanceof Error) return error.message;
		return typeof error === 'string' ? error : 'An unexpected error occurred.';
	}

	public formatHour(hour: number): string {
		return new Intl.DateTimeFormat(this.language.locale(), {
			hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
		}).format(new Date(Date.UTC(2000, 0, 1, hour)));
	}

	public countSelectedSlots(slots: ScheduleEditorRow[]): number {
		return slots.filter((slot) => this.isSelected(slot.id)).length;
	}

	public getSlotDraftDate(slot: ScheduleEditorRow): string {
		return (slot.id ? this.slotDateDrafts.get(slot.id) : undefined) ?? getZonedDateKey(slot.dateTime);
	}

	public getSlotDraftHour(slot: ScheduleEditorRow): number {
		return (slot.id ? this.slotHourDrafts.get(slot.id) : undefined) ?? getZonedDateParts(slot.dateTime).hour;
	}
}
