import { type WritableSignal, signal } from '@angular/core';
import { AlertController } from '@santashop/core/ui';
import fc from 'fast-check';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { DateTimeSlot } from '@santashop/models';
import { StaffAccess, AuthService } from '@santashop/core/admin/firestore';
import { provideProgramYearMock } from '../../../../../test-helpers';
import { ScheduleEditor } from './schedule-editor';
import { ScheduleStore } from './schedule-store';

import { createMock, deferred } from '../../../../../../../test-helpers/vitest';
type Row = Parameters<ScheduleEditor['updateCapacity']>[0];

describe('ScheduleEditor', () => {
	let schedule: ScheduleEditor;

	const owner = signal(true);
	let slots: WritableSignal<DateTimeSlot[]>;
	let editor: Mocked<ScheduleStore>;
	let alerts: Mocked<AlertController>;

	beforeEach(() => {
		owner.set(true);
		slots = signal<DateTimeSlot[]>([]);
		editor = createMock<ScheduleStore>([
			'previewCreateSlots',
			'startCreateSlots',
			'bulkUpdate',
			'updateSlotDateTime',
			'deleteSlot',
		]);
		const year = signal(2025);
		Object.assign(editor, { slots, year });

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
				ScheduleEditor,
				provideProgramYearMock(2025),
				{ provide: ScheduleStore, useValue: editor },
				{ provide: AlertController, useValue: alerts },
				{ provide: StaffAccess, useValue: { isOwner: owner } },
				{
					provide: AuthService,
					useValue: {
						reauthenticate: vi.fn(),
					},
				},
			],
		});
		schedule = TestBed.inject(ScheduleEditor);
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
					await schedule.updateCapacity(slot, value);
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
						expect(schedule.statusMessage()).toContain(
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
					schedule.setSlotDateDraft('edit', date);
					schedule.setSlotHourDraft('edit', h);
					await schedule.saveSlotDateTime(slot);
					expect(save).toHaveBeenLastCalledWith('edit', expected);
					const unchanged = createRow({
						id: 'unchanged',
						dateTime: expected,
					});
					expect(schedule.getSlotDraftDate(unchanged)).toBe(date);
					expect(schedule.getSlotDraftHour(unchanged)).toBe(h);
					await schedule.saveSlotDateTime(unchanged);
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
		slots.set([slot]);
		const capacityWrite = deferred<void>();
		editor.bulkUpdate.mockReturnValueOnce(capacityWrite.promise);
		const capacityUpdate = schedule.updateCapacity(slot, '3');
		await vi.waitFor(() => {
			expect(editor.bulkUpdate).toHaveBeenCalledWith(
				[expect.objectContaining({ id: 'slot-1', maxSlots: 2 })],
				{ maxSlots: 3 },
			);
		});
		schedule.setSlotDateDraft('slot-1', '2025-12-13');
		schedule.setSlotHourDraft('slot-1', 14);

		await schedule.saveSlotDateTime(slot);

		expect(editor.updateSlotDateTime).toHaveBeenCalledWith(
			'slot-1',
			new Date('2025-12-13T21:00:00Z'),
		);
		expect(editor.bulkUpdate).toHaveBeenCalledOnce();

		capacityWrite.resolve(undefined);
		await capacityUpdate;
	});

	it('previews the requested schedule but starts it only after valid owner confirmation', async () => {
		const phrase = 'INITIALIZE SCHEDULE test-project 2025';
		const corrected = { password: ' secret ', phrase };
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
		schedule.generatorForm.setValue({
			startDate: '2025-12-12',
			endDate: '2025-12-12',
			capacity: 5,
			startHour: 10,
			endHour: 11,
		});
		const generate = schedule.generateSlots();
		await schedule.generateSlots();
		expect(editor.previewCreateSlots).toHaveBeenCalledOnce();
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
		expect(auth.reauthenticate).toHaveBeenCalledExactlyOnceWith(corrected.password);
		expect(start).toHaveBeenCalledExactlyOnceWith('preview-1', phrase);
		expect(schedule.statusMessage()).toBe(
			'Created 2 schedules and skipped 1 duplicates.',
		);
	});
	it.each(['year', 'permission'])('discards schedule approval when the %s changes before confirmation', async change => {
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce({
			present: vi.fn(),
			onDidDismiss: vi.fn().mockImplementation(async () => {
				if (change === 'year') schedule.changeYear(2026);
				else owner.set(false);
				const values = { password: 'secret', phrase: 'INITIALIZE SCHEDULE test-project 2025' };
				return { role: 'confirm', data: { values } };
			}),
		});
		schedule.generatorForm.patchValue({ startDate: '2025-12-12', endDate: '2025-12-12', capacity: 5 });
		await schedule.generateSlots();
		expect(alerts.create).toHaveBeenCalledOnce();
		expect(TestBed.inject(AuthService).reauthenticate).not.toHaveBeenCalled();
		expect(editor.startCreateSlots).not.toHaveBeenCalled();
	});

	it('does not generate schedules with an invalid form or a cancelled confirmation', async () => {
		await schedule.generateSlots();
		expect(editor.previewCreateSlots).not.toHaveBeenCalled();

		schedule.generatorForm.setValue({
			startDate: '2025-12-12',
			endDate: '2025-12-12',
			capacity: 5,
			startHour: 10,
			endHour: 10,
		});
		await schedule.generateSlots();

		expect(editor.startCreateSlots).not.toHaveBeenCalled();
		expect(
			TestBed.inject(AuthService).reauthenticate,
		).not.toHaveBeenCalled();
		expect(alerts.create).toHaveBeenCalledTimes(1);
	});

	it('applies only the requested bulk edits and rejects empty or invalid selections', async () => {
		const ids = ['slot-1', 'slot-2', 'slot-3'];
		slots.set(ids.map((id) => createSlot({ id, slotsReserved: undefined })));
		expect(schedule.slots().every(slot => slot.slotsReserved === 0)).toBe(true);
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
					schedule.clearSelection();
					for (const id of selected) schedule.toggleSelection(id, true);
					schedule.bulkEditForm.setValue({
						capacity: count,
						enabled,
					});
					await schedule.applyBulkEdit();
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
					expect(schedule.statusMessage()).toContain(
						'Updated ' + selected.length + ' selected schedules',
					);
					expect(schedule.bulkEditForm.value).toEqual({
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
		slots.set([first, second]);
		schedule.clearSelection();
		for (const id of ['slot-1', 'slot-2']) schedule.toggleSelection(id, true);

		await schedule.updateEnabled(first, false);
		expect(editor.bulkUpdate).toHaveBeenLastCalledWith(
			expect.arrayContaining([
				expect.objectContaining({ id: 'slot-1' }),
				expect.objectContaining({ id: 'slot-2' }),
			]),
			{ enabled: false },
		);

		expect(schedule.statusMessage()).toBe('Disabled 2 schedules.');
		editor.bulkUpdate.mockRejectedValueOnce(new Error('offline'));
		await schedule.updateEnabled(first, true);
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
				slots.set(entries);
				const groups = schedule.groupedSlots();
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
				schedule.toggleAllLoadedSlots();
				expect(schedule.allLoadedSlotsSelected()).toBe(true);
				schedule.toggleAllLoadedSlots();
				expect(schedule.hasSelections()).toBe(false);
				schedule.toggleAllLoadedSlots();
				schedule.toggleSelection('early', false);
				expect(schedule.selectedCount()).toBe(2);
				expect(schedule.countSelectedSlots(groups[1].slots)).toBe(1);
				schedule.clearSelection();
				expect(schedule.hasSelections()).toBe(false);
			}),
			{ seed: 20261213, numRuns: 10 },
		);
		schedule.toggleSelection('late', true);
		const previous = createRow({ id: 'late' });
		schedule.setSlotDateDraft('late', '2025-11-15');
		schedule.changeYear(2026);
		expect(schedule.getSlotDraftDate(previous)).toBe('2025-12-12');
		expect(schedule.hasSelections()).toBe(false);
		expect(schedule.year()).toBe(2026);
	});
	it('ignores a failed update after switching years', async () => {
		editor.bulkUpdate.mockRejectedValueOnce(new Error('Stale error'));
		const write = schedule.updateEnabled(createRow({}), true);
		schedule.changeYear(2026);
		await write;
		expect(schedule.statusMessage()).toBe('');
		expect(alerts.create).not.toHaveBeenCalled();
	});

	it('does not select, move or delete an unidentified slot', async () => {
		const slot = createRow({ id: undefined });
		schedule.toggleSelection(slot.id, true);
		schedule.setSlotDateDraft(slot.id, '2025-12-13');
		schedule.setSlotHourDraft(slot.id, 15);
		expect(schedule.hasSelections()).toBe(false);
		expect(schedule.getSlotDraftDate(slot)).toBe('2025-12-12');
		expect(schedule.getSlotDraftHour(slot)).toBe(10);
		await schedule.saveSlotDateTime(slot);
		await schedule.confirmDelete(slot);
		expect(editor.updateSlotDateTime).not.toHaveBeenCalled();
		expect(alerts.create).not.toHaveBeenCalled();
		expect(editor.deleteSlot).not.toHaveBeenCalled();
	});
	it('clears stale drafts and preserves valid date and hour values after a rejected edit', async () => {
		schedule.setSlotDateDraft('slot-1', '2025-12-13');
		schedule.setSlotHourDraft('slot-1', 25);
		const slot = createRow({ id: 'slot-1' });
		expect(schedule.getSlotDraftDate(slot)).toBe('2025-12-13');
		expect(schedule.getSlotDraftHour(slot)).toBe(10);
		editor.updateSlotDateTime.mockRejectedValueOnce('offline');
		await schedule.saveSlotDateTime(slot);
		expect(schedule.getSlotDraftDate(slot)).toBe('2025-12-13');
		expect(alerts.create).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'offline' }),
		);
		schedule.setSlotDateDraft('slot-1', '');
		schedule.setSlotHourDraft('slot-1', 12);
		schedule.setSlotHourDraft('slot-1', null);
		expect(schedule.getSlotDraftDate(slot)).toBe('2025-12-12');
		expect(schedule.getSlotDraftHour(slot)).toBe(10);
		expect(schedule.formatHour(0)).toBe('12:00 AM');
		expect(schedule.formatHour(13)).toBe('1:00 PM');
	});

	it('preserves newer changes when an earlier time edit finishes', async () => {
		const slot = createRow({ id: 'slot-1' });
		const update = deferred<void>();
		editor.updateSlotDateTime.mockReturnValueOnce(update.promise);
		schedule.setSlotHourDraft(slot.id, 14);
		const saving = schedule.saveSlotDateTime(slot);
		schedule.setSlotHourDraft(slot.id, 18);
		schedule.setSlotDateDraft(slot.id, '2025-12-15');
		update.resolve();
		await saving;
		expect(schedule.getSlotDraftHour(slot)).toBe(18);
		expect(schedule.getSlotDraftDate(slot)).toBe('2025-12-15');
	});

	it.each(['destructive', 'cancel', 'year', 'exit'])('requires a current confirmation to delete a reserved slot (%s)', async action => {
		schedule.toggleSelection('slot-1', true);
		vi.mocked(alerts.create, { partial: true }).mockResolvedValueOnce({
			present: vi.fn(),
			onDidDismiss: async () => {
				if (action === 'year') schedule.changeYear(2026);
				if (action === 'exit') TestBed.resetTestingModule();
				return { role: action === 'cancel' ? 'cancel' : 'destructive' };
			},
		});
		await schedule.confirmDelete(createRow({ id: 'slot-1', slotsReserved: 1 }));
		expect(alerts.create).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('1 reservation') }));
		if (action !== 'destructive') return expect(editor.deleteSlot).not.toHaveBeenCalled();
		expect(editor.deleteSlot).toHaveBeenCalledExactlyOnceWith('slot-1');
		expect(schedule.isSelected('slot-1')).toBe(false);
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
