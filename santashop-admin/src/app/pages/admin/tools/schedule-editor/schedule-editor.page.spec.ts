import fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AlertController } from '@ionic/angular/standalone';

import { BehaviorSubject } from 'rxjs';
import { DateTimeSlot } from '@santashop/models';
import { AuthService } from '@santashop/core/admin/firestore';
import {
	provideProgramYearMock,
	requireDefined,
} from '../../../../../test-helpers';
import { ScheduleEditorPage } from './schedule-editor.page';
import { ScheduleEditorService } from './schedule-editor.service';

import { createMock, deferred } from '../../../../../../../test-helpers/vitest';
type Row = Parameters<ScheduleEditorPage['updateCapacity']>[0];

describe('ScheduleEditorPage', () => {
	let component: ScheduleEditorPage;

	let slots: BehaviorSubject<DateTimeSlot[]>;
	let editor: Mocked<ScheduleEditorService>;
	let alerts: Mocked<AlertController>;

	beforeEach(() => {
		slots = new BehaviorSubject<DateTimeSlot[]>([]);
		editor = createMock<ScheduleEditorService>([
			'previewCreateSlots',
			'startCreateSlots',
			'bulkUpdate',
			'updateSlot',
			'updateSlotDateTime',
			'deleteSlot',
			'setYear',
			'refresh',
		]);
		Object.defineProperty(editor, 'slots$', { value: slots });

		editor.previewCreateSlots.mockResolvedValue({
			previewId: 'preview-1',
			operation: 'initialize-schedule',
			projectId: 'test-project',
			programYear: 2025,
			expiresAt: new Date(Date.now() + 60000).toISOString(),
			confirmationPhrase: 'INITIALIZE SCHEDULE test-project 2025',
			counts: { requestedSlots: 1 },
			seasonRestricted: false,
		});
		alerts = createMock<AlertController>(['create']);
		vi.mocked(alerts.create, { partial: true }).mockResolvedValue({
			present: vi.fn(),
			dismiss: vi.fn(),
			onDidDismiss: vi.fn().mockResolvedValue({ role: 'cancel' }),
		});

		TestBed.configureTestingModule({
			providers: [
				ScheduleEditorPage,
				provideProgramYearMock(2025),
				{ provide: ScheduleEditorService, useValue: editor },
				{ provide: AlertController, useValue: alerts },
				{
					provide: AuthService,
					useValue: {
						isOwner$: new BehaviorSubject(true),
						reauthenticate: vi.fn(),
					},
				},
			],
		});
		component = TestBed.inject(ScheduleEditorPage);
	});

	it('updates inline capacity only for non-negative whole numbers', async () => {
		const slot = createRow({ id: 'slot-1' });
		await fc.assert(
			fc.asyncProperty(
				fc.oneof(
					fc.integer({ min: -100, max: 100 }).map(String),
					fc
						.integer({ min: -100, max: 100 })
						.map((value) => String(value + 0.5)),
					fc.constantFrom('', 'invalid', null),
				),
				async (value) => {
					alerts.create.mockClear();
					editor.bulkUpdate.mockClear();
					await component.updateCapacity(slot, valueEvent(value));
					const number = Number(value);
					if (
						value !== '' &&
						value !== null &&
						Number.isInteger(number) &&
						number >= 0
					) {
						expect(
							editor.bulkUpdate,
						).toHaveBeenCalledExactlyOnceWith([slot], {
							maxSlots: number,
						});
						expect(alerts.create).not.toHaveBeenCalled();
						expect(component.statusMessage).toContain(
							'Updated capacity on 1 schedule',
						);
					} else {
						expect(editor.bulkUpdate).not.toHaveBeenCalled();
						expect(alerts.create).toHaveBeenCalledWith(
							expect.objectContaining({
								header: 'Invalid capacity',
							}),
						);
					}
				},
			),
			{
				seed: 20261211,
				numRuns: 40,
				examples: [[''], ['1.5'], ['-1'], ['0'], ['1'], [null]],
			},
		);
	});
	it('keeps Denver dates and hours together when saving new drafts or unchanged late slots', async () => {
		const save = editor.updateSlotDateTime;
		const hour = fc.integer({ min: 0, max: 23 });
		await fc.assert(
			fc.asyncProperty(
				fc.integer({ min: 1, max: 31 }),
				hour,
				async (day, h) => {
					const date = '2025-12-' + String(day).padStart(2, '0');
					const expected = new Date(Date.UTC(2025, 11, day, h + 7));
					const slot = createRow({ id: 'edit' });
					component.setSlotDateDraft('edit', valueEvent(date));
					component.setSlotHourDraft('edit', valueEvent(h));
					await component.saveSlotDateTime(slot);
					expect(save).toHaveBeenLastCalledWith('edit', expected);
					const unchanged = createRow({
						id: 'unchanged',
						dateTime: expected,
					});
					expect(component.getSlotDraftDate(unchanged)).toBe(date);
					expect(component.getSlotDraftHour(unchanged)).toBe(h);
					await component.saveSlotDateTime(unchanged);
					expect(save).toHaveBeenLastCalledWith(
						'unchanged',
						expected,
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 18,
				examples: [
					[13, 14],
					[12, 17],
					[31, 23],
					[1, 0],
				],
			},
		);
	});

	it('saveSlotDateTime() does not overwrite a pending capacity update', async () => {
		const slot = createRow({
			id: 'slot-1',
			maxSlots: 2,
			enabled: true,
		});
		slots.next([slot]);
		const capacityWrite = deferred<void>();
		editor.bulkUpdate.mockReturnValueOnce(capacityWrite.promise);
		const capacityUpdate = component.updateCapacity(slot, valueEvent('3'));
		await vi.waitFor(() => {
			expect(editor.bulkUpdate).toHaveBeenCalledWith(
				[expect.objectContaining({ id: 'slot-1', maxSlots: 2 })],
				{ maxSlots: 3 },
			);
		});
		component.setSlotDateDraft('slot-1', valueEvent('2025-12-13'));
		component.setSlotHourDraft('slot-1', valueEvent(14));

		await component.saveSlotDateTime(slot);

		expect(editor.updateSlotDateTime).toHaveBeenCalledWith(
			'slot-1',
			new Date('2025-12-13T21:00:00Z'),
		);
		expect(editor.updateSlot).not.toHaveBeenCalled();

		capacityWrite.resolve(undefined);
		await capacityUpdate;
	});

	it('previews the requested schedule but starts it only after valid owner confirmation', async () => {
		const phrase = 'INITIALIZE SCHEDULE test-project 2025';
		const corrected = { password: 'secret', phrase };
		const dismissal = deferred<{
			role: string;
			data: { values: typeof corrected };
		}>();
		const alert = {
			message: '',
			present: vi.fn(),
			onDidDismiss: vi.fn().mockReturnValue(dismissal.promise),
		};
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce(
			alert,
		);
		const start = editor.startCreateSlots;
		start.mockResolvedValue({ created: 2, skipped: 1 });
		component.generatorForm.setValue({
			startDate: '2025-12-12',
			endDate: '2025-12-12',
			capacity: 5,
			startHour: 10,
			endHour: 11,
		});
		const generate = component.generateSlots();
		await vi.waitFor(() => expect(alert.onDidDismiss).toHaveBeenCalled());
		expect(editor.previewCreateSlots).toHaveBeenCalledWith(
			expect.arrayContaining([
				expect.objectContaining({ maxSlots: 5, programYear: 2025 }),
			]),
		);
		const confirm = alerts.create.mock.calls[0]?.[0]?.buttons?.find(
			(button) => typeof button !== 'string' && button.role === 'confirm',
		);
		if (!confirm || typeof confirm === 'string' || !confirm.handler)
			throw new Error('Missing confirm handler');
		const submit = confirm.handler;
		const auth = TestBed.inject(AuthService);
		const wrong = fc.string({ maxLength: 25 });
		await fc.assert(
			fc.asyncProperty(fc.boolean(), wrong, async (blank, text) => {
				const input = blank
					? { password: ' '.repeat(text.length), phrase }
					: { password: 'secret', phrase: text };
				expect(await submit(input)).toBe(false);

				expect(auth.reauthenticate).not.toHaveBeenCalled();
				expect(start).not.toHaveBeenCalled();
			}),
			{
				seed: 20261213,
				numRuns: 20,
				examples: [
					[true, ''],
					[false, ''],
					[false, 'WRONG PHRASE'],
				],
			},
		);
		expect(await submit(corrected)).toBe(true);
		dismissal.resolve({ role: 'confirm', data: { values: corrected } });
		await generate;
		expect(auth.reauthenticate).toHaveBeenCalledExactlyOnceWith('secret');
		expect(start).toHaveBeenCalledExactlyOnceWith('preview-1', phrase);
		expect(component.statusMessage).toBe(
			'Created 2 schedules and skipped 1 duplicates.',
		);
	});
	it('does not generate schedules with an invalid form or a cancelled confirmation', async () => {
		await component.generateSlots();
		expect(editor.previewCreateSlots).not.toHaveBeenCalled();

		component.generatorForm.setValue({
			startDate: '2025-12-12',
			endDate: '2025-12-12',
			capacity: 5,
			startHour: 10,
			endHour: 10,
		});
		await component.generateSlots();

		expect(editor.startCreateSlots).not.toHaveBeenCalled();
		expect(
			TestBed.inject(AuthService).reauthenticate,
		).not.toHaveBeenCalled();
		expect(alerts.create).toHaveBeenCalledTimes(1);
	});

	it('applies only the requested bulk edits and rejects empty or invalid selections', async () => {
		const ids = ['slot-1', 'slot-2', 'slot-3'];
		slots.next(ids.map((id) => createSlot({ id })));
		const write = editor.bulkUpdate;
		const capacity = fc.option(fc.integer({ min: -2, max: 40 }));
		const state = fc.constantFrom('', 'enabled', 'disabled');
		await fc.assert(
			fc.asyncProperty(
				fc.subarray(ids),
				capacity,
				state,
				async (selected, count, enabled) => {
					vi.clearAllMocks();
					component.selectedSlotIds = new Set(selected);
					component.bulkEditForm.setValue({
						capacity: count,
						enabled,
					});
					await component.applyBulkEdit();
					let header: string | undefined;
					if (!selected.length) header = 'No schedules selected';
					else if (count !== null && count < 0)
						header = 'Invalid capacity';
					else if (count === null && !enabled)
						header = 'Nothing to update';
					if (header) {
						expect(write).not.toHaveBeenCalled();
						expect(alerts.create).toHaveBeenCalledWith(
							expect.objectContaining({ header }),
						);
						return;
					}
					const changes = {
						...(count === null ? {} : { maxSlots: count }),
						...(enabled ? { enabled: enabled === 'enabled' } : {}),
					};
					expect(write).toHaveBeenCalledExactlyOnceWith(
						selected.map((id) => expect.objectContaining({ id })),
						changes,
					);
					expect(component.statusMessage).toContain(
						'Updated ' + selected.length + ' selected schedules',
					);
					expect(component.bulkEditForm.value).toEqual({
						capacity: null,
						enabled: '',
					});
				},
			),
			{
				seed: 20261213,
				numRuns: 28,
				examples: [
					[[], null, ''],
					[ids, null, ''],
					[ids, -1, ''],
					[ids, 8, 'disabled'],
					[ids, null, 'enabled'],
				],
			},
		);
	});

	it('updates enabled state for the selected rows and reports a service error', async () => {
		const first = createRow({ id: 'slot-1' });
		const second = createRow({ id: 'slot-2' });
		slots.next([first, second]);
		component.selectedSlotIds = new Set(['slot-1', 'slot-2']);

		await component.updateEnabled(first, checkEvent(false));
		expect(editor.bulkUpdate).toHaveBeenLastCalledWith(
			expect.arrayContaining([
				expect.objectContaining({ id: 'slot-1' }),
				expect.objectContaining({ id: 'slot-2' }),
			]),
			{ enabled: false },
		);

		expect(component.statusMessage).toBe('Disabled 2 schedules.');
		editor.bulkUpdate.mockRejectedValueOnce(new Error('offline'));
		await component.updateEnabled(first, checkEvent(true));
		expect(alerts.create).toHaveBeenCalledWith(
			expect.objectContaining({
				header: 'Unable to update schedules',
				message: 'offline',
			}),
		);
	});

	it('groups reservations by Denver day and preserves excess demand when selecting slots', () => {
		const counts = fc.integer({ min: 1, max: 100 });
		fc.assert(
			fc.property(counts, counts, (capacity, extra) => {
				const entries = [
					createSlot({
						id: 'late',
						dateTime: new Date('2025-12-13T06:00:00Z'),
						maxSlots: capacity,
						slotsReserved: capacity + extra,
					}),
					createSlot({
						id: 'early',
						dateTime: new Date('2025-12-13T07:00:00Z'),
						maxSlots: capacity,
						slotsReserved: capacity,
					}),
					createSlot({
						id: 'free',
						dateTime: new Date('2025-12-13T08:00:00Z'),
						maxSlots: capacity,
					}),
				];
				slots.next(entries);
				const groups = component.groupedSlots();
				expect(groups).toMatchObject([
					{
						dateKey: '2025-12-12',
						slots: [
							{
								id: 'late',
								capacityState: 'over-capacity',
								remaining: -extra,
							},
						],
					},
					{
						dateKey: '2025-12-13',
						slots: [
							{
								id: 'early',
								capacityState: 'at-capacity',
								remaining: 0,
							},
							{
								id: 'free',
								capacityState: 'available',
								remaining: capacity,
							},
						],
					},
				]);
				component.toggleAllLoadedSlots();
				expect(component.allLoadedSlotsSelected).toBe(true);
				component.toggleAllLoadedSlots();
				expect(component.hasSelections).toBe(false);
				component.toggleAllLoadedSlots();
				component.toggleSelection('early', checkEvent(false));
				expect(component.selectedCount).toBe(2);
				expect(component.countSelectedSlots(groups[1].slots)).toBe(1);
				component.clearSelection();
				expect(component.hasSelections).toBe(false);
			}),
			{ seed: 20261213, numRuns: 10 },
		);
		component.toggleSelection('late', checkEvent(true));
		component.year = 2026;
		component.onYearChange();
		expect(component.hasSelections).toBe(false);
		expect(editor.setYear).toHaveBeenCalledWith(2026);
	});
	it('does not select, move or delete an unidentified slot', async () => {
		const slot = createRow({ id: undefined });
		component.toggleSelection(slot.id, checkEvent(true));
		component.setSlotDateDraft(slot.id, valueEvent('2025-12-13'));
		component.setSlotHourDraft(slot.id, valueEvent(15));
		expect(component.hasSelections).toBe(false);
		expect(component.getSlotDraftDate(slot)).toBe('2025-12-12');
		expect(component.getSlotDraftHour(slot)).toBe(10);
		await component.saveSlotDateTime(slot);
		await component.confirmDelete(slot);
		expect(editor.updateSlotDateTime).not.toHaveBeenCalled();
		expect(alerts.create).not.toHaveBeenCalled();
		expect(editor.deleteSlot).not.toHaveBeenCalled();
	});
	it('clears stale drafts and preserves valid date and hour values after a rejected edit', async () => {
		component.setSlotDateDraft('slot-1', valueEvent('2025-12-13'));
		component.setSlotHourDraft('slot-1', valueEvent(25));
		const slot = createRow({ id: 'slot-1' });
		expect(component.getSlotDraftDate(slot)).toBe('2025-12-13');
		expect(component.getSlotDraftHour(slot)).toBe(10);
		editor.updateSlotDateTime.mockRejectedValueOnce('offline');
		await component.saveSlotDateTime(slot);
		expect(component.getSlotDraftDate(slot)).toBe('2025-12-13');
		expect(alerts.create).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'offline' }),
		);
		component.setSlotDateDraft('slot-1', valueEvent(''));
		component.setSlotHourDraft('slot-1', valueEvent(12));
		component.setSlotHourDraft('slot-1', valueEvent(null));
		expect(component.getSlotDraftDate(slot)).toBe('2025-12-12');
		expect(component.getSlotDraftHour(slot)).toBe(10);
		expect(component.formatHour(0)).toBe('12:00 AM');
		expect(component.formatHour(13)).toBe('1:00 PM');
	});

	it('preserves newer changes when an earlier time edit finishes', async () => {
		const slot = createRow({ id: 'slot-1' });
		const update = deferred<void>();
		editor.updateSlotDateTime.mockReturnValueOnce(update.promise);
		component.setSlotHourDraft(slot.id, valueEvent(14));
		const saving = component.saveSlotDateTime(slot);
		component.setSlotHourDraft(slot.id, valueEvent(18));
		component.setSlotDateDraft(slot.id, valueEvent('2025-12-15'));
		update.resolve();
		await saving;
		expect(component.getSlotDraftHour(slot)).toBe(18);
		expect(component.getSlotDraftDate(slot)).toBe('2025-12-15');
	});

	it('deletes a confirmed schedule and removes it from the selection', async () => {
		component.selectedSlotIds = new Set(['slot-1']);

		await component.confirmDelete(
			createRow({ id: 'slot-1', slotsReserved: 1 }),
		);
		const options = requireDefined(alerts.create.mock.calls[0])[0] as {
			message: string;
			buttons: { role?: string; handler?: () => Promise<void> }[];
		};
		expect(options.message).toContain('1 reservation');
		await requireDefined(
			requireDefined(
				options.buttons.find((button) => button.role === 'destructive'),
			).handler,
		)();

		expect(editor.deleteSlot).toHaveBeenCalledWith('slot-1');
		expect(component.isSelected('slot-1')).toBe(false);
	});
});

function createSlot(overrides: Partial<DateTimeSlot>): DateTimeSlot {
	return {
		id: 'slot-default',
		programYear: 2025,
		dateTime: new Date('2025-12-12T17:00:00Z'),
		maxSlots: 10,
		slotsReserved: 0,
		enabled: true,
		...overrides,
	};
}

function createRow(overrides: Partial<DateTimeSlot>): Row {
	const slot = createSlot(overrides);
	const slotsReserved = slot.slotsReserved ?? 0;
	return {
		...slot,
		remaining: slot.maxSlots - slotsReserved,
		slotsReserved,
		capacityState: 'available',
	};
}
function valueEvent(value: string | number | null): Event {
	return new CustomEvent('ionChange', { detail: { value } });
}
function checkEvent(checked: boolean): Event {
	return new CustomEvent('ionChange', { detail: { checked } });
}
