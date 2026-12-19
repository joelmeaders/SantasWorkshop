import { AlertController } from '@santashop/core/ui';
import { deferred } from '../../../../../test-helpers/vitest';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RegistrationCompleteGuard } from '../guards/registration-complete.guard';
import type { User as FirebaseUser } from 'firebase/auth';
import { Timestamp } from 'firebase/firestore/lite';
import {
	BehaviorSubject,
	firstValueFrom,
	from,
	of,
	type Observable,
	Subject,
	Subscription,
	throwError,
} from 'rxjs';
import {
	type AnalyticsEventName,
	AnalyticsWrapper,
	AuthService, StaffAccess, StorageWrapper,
	AuthWrapper,
	FireRepoLite,
	FunctionsWrapper,
	type IFireRepoCollection,
} from '@santashop/core';
import { ToyType, type Child, type Registration } from '@santashop/models';
import { PreRegistrationService, RegistrationDetails } from './pre-registration.service';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import en from '../../../assets/i18n/en.json';
import es from '../../../assets/i18n/es.json';
import { ticketImage } from './ticket-image';

const child = (): Child => ({
	id: 7,
	firstName: 'Taylor',
	lastName: 'Smith',
	dateOfBirth: new Date('2017-03-04T00:00:00.000Z'),
	toyType: ToyType.boy,
	enabled: true,
});
const registration = (uid = 'first'): Registration => ({
	uid,
	qrCodeStoragePath: `registrations/${uid}/ticket.png`,
	children: [child()],
	dateTimeSlot: {
		id: 'slot-1',
		dateTime: new Date('2026-12-12T18:00:00.000Z'),
	},
	registrationSubmittedOn: new Date('2026-11-01T12:00:00.000Z'),
});
// Only identity is read by this service; other Firebase User SDK members are outside this fixture.
const identity = (uid: string): FirebaseUser =>
	({
		uid,
		getIdTokenResult: () => Promise.resolve({ claims: {} }),
	}) as FirebaseUser;
type Mutation = () => Promise<{ data: true }>;
const mutate = (): ReturnType<typeof vi.fn<Mutation>> =>
	vi.fn<Mutation>().mockResolvedValue({ data: true });
describe('PreRegistrationService', () => {
	let service: PreRegistrationService;
	let auth: BehaviorSubject<FirebaseUser | null>;
	let snapshot: Subject<Registration | undefined>;
	let read: ReturnType<
		typeof vi.fn<IFireRepoCollection<Registration>['read']>
	>;
	let getQr: ReturnType<typeof vi.fn<StorageWrapper['getDownloadUrl']>>;
	const log =
		vi.fn<(eventName: AnalyticsEventName, eventParams?: object) => void>();
	const present = vi.fn();
	const createAlert = vi.fn();
	const functions = {
		resumeAccountSetup: vi.fn<FunctionsWrapper['resumeAccountSetup']>(),
		saveDraftChild: mutate(),
		deleteDraftChild: mutate(),
		setDraftAppointment: mutate(),
		completeRegistration: mutate(),
		undoRegistration: mutate(),
		changeRegistrationDateTime: mutate(),
	};
	let subscriptions: Subscription;
	const observe = <T>(source: Observable<T>): T[] => {
		const values: T[] = [];
		subscriptions.add(source.subscribe((value) => values.push(value)));
		return values;
	};

	beforeEach(() => {
		subscriptions = new Subscription();
		auth = new BehaviorSubject<FirebaseUser | null>(null);
		snapshot = new Subject<Registration | undefined>();
		read = vi
			.fn<IFireRepoCollection<Registration>['read']>()
			.mockReturnValue(snapshot);
		getQr = vi
			.fn<StorageWrapper['getDownloadUrl']>()
			.mockResolvedValue('ticket-url');
		vi.clearAllMocks();
		functions.resumeAccountSetup.mockRejectedValue(
			new Error('No saved signup intent'),
		);
		createAlert.mockResolvedValue({
			present,
			onDidDismiss: vi.fn().mockResolvedValue({}),
			dismiss: vi.fn().mockResolvedValue(true),
		});
		TestBed.configureTestingModule({
			providers: [
				provideRouter([]),
				{
					provide: AuthWrapper,
					useValue: {
						authState: (): Observable<FirebaseUser | null> => auth,
						signOut: async (): Promise<void> => {
							auth.next(null);
						},
					},
				},
				provideTranslateService(),
				{
					provide: FireRepoLite,
					useValue: {
						collection: (): { read: typeof read } => ({ read }),
					},
				},
				{ provide: StorageWrapper, useValue: { getDownloadUrl: getQr } },
				{
					provide: AnalyticsWrapper,
					useValue: { logEventWithParams: log },
				},
				{ provide: AlertController, useValue: { create: createAlert } },
				{ provide: FunctionsWrapper, useValue: functions },
			],
		});
		const translate = TestBed.inject(TranslateService);
		translate.setTranslation('en', en);
		translate.setTranslation('es', es);
		translate.use('en');
		service = TestBed.inject(PreRegistrationService);
	});
	afterEach(() => subscriptions.unsubscribe());

	it('shares one read, hides stale data and waits for each authenticated identity', () => {
		const visible = observe(service.userRegistration$);
		auth.next(identity('first'));
		const completed = observe(service.registrationCompleteResolved$);
		expect(completed).toEqual([]);
		expect(visible.at(-1)).toBeUndefined();
		expect(read).toHaveBeenCalledExactlyOnceWith('first', 'uid');
		snapshot.next(registration());
		expect(completed).toEqual([true]);
		expect(visible.at(-1)?.uid).toBe('first');
		fc.assert(
			fc.property(fc.uuid(), (uid) => {
				const previous = snapshot;
				snapshot = new Subject<Registration | undefined>();
				read.mockReturnValue(snapshot);
				const count = completed.length;
				auth.next(identity(uid));
				expect(previous.observed).toBe(false);
				previous.next(registration('stale'));
				expect(visible.at(-1)).toBeUndefined();
				expect(completed).toHaveLength(count);
				snapshot.next(registration(uid));
				expect(visible.at(-1)?.uid).toBe(uid);
				auth.next(null);
				expect(snapshot.observed).toBe(false);
				expect(visible.at(-1)).toBeUndefined();
				expect(completed.at(-1)).toBe(false);
				expect(log).not.toHaveBeenCalled();
			}),
			{ seed: 20261213, numRuns: 10 },
		);
	});

	it('normalizes a shared read without changing stored objects', () => {
		const stored = registration();
		const timestamp = Timestamp.fromDate(child().dateOfBirth);
		stored.children = [
			{ ...child(), dateOfBirth: timestamp as unknown as Date },
		];
		stored.dateTimeSlot = {
			id: 'slot-1',
			dateTime: timestamp as unknown as Date,
		};
		const visible = observe(service.userRegistration$);
		const details = TestBed.runInInjectionContext(() => new RegistrationDetails());
		auth.next(identity('first'));
		snapshot.next(stored);
		expect(visible.at(-1)).not.toBe(stored);
		expect(details.children()[0].dateOfBirth).toEqual(timestamp.toDate());
		expect(visible.at(-1)?.dateTimeSlot?.dateTime).toEqual(
			timestamp.toDate(),
		);
		expect(stored.children[0].dateOfBirth).toBe(timestamp);
		expect(stored.dateTimeSlot.dateTime).toBe(timestamp);
		expect(read).toHaveBeenCalledOnce();
	});

	it('keeps an incomplete child editable while receiving the corrected birthday', () => {
		const details = TestBed.runInInjectionContext(() => new RegistrationDetails());
		auth.next(identity('first'));
		const record = registration();
		const incomplete = { ...child(), error: 'Missing birthday' };
		Reflect.deleteProperty(incomplete, 'dateOfBirth');
		snapshot.next({ ...record, children: [incomplete] });
		expect(details.children()[0]).toMatchObject({ id: incomplete.id, firstName: 'Taylor' });
		expect(details.canSchedule()).toBe(false);
		snapshot.next(record);
		expect(details.children()[0].dateOfBirth).toEqual(child().dateOfBirth);
		expect(details.canSchedule()).toBe(true);
		expect(createAlert).not.toHaveBeenCalled();
	});

	it('distinguishes draft, submitted and checked-in states independently of child errors', () => {
		const complete = observe(service.registrationComplete$);
		const details = TestBed.runInInjectionContext(() => new RegistrationDetails());
		auth.next(identity('first'));
		const family = fc.option(fc.array(fc.boolean(), { maxLength: 6 }), {
			nil: undefined,
		});
		fc.assert(
			fc.property(
				family,
				fc.boolean(),
				fc.boolean(),
				fc.boolean(),
				(errors, booked, sent, hasCheckedIn) => {
					const record = registration();
					record.children = errors?.map((bad, id) => ({
						...child(),
						id,
						...(bad ? { error: 'invalid_age' } : {}),
					}));
					if (!booked) record.dateTimeSlot = undefined;
					if (!sent) record.registrationSubmittedOn = undefined;
					record.hasCheckedIn = hasCheckedIn;
					snapshot.next(record);
					const eligible = !!errors?.length && booked;
					expect(complete.at(-1)).toBe(eligible && sent);
					expect(details.canSubmit()).toBe(eligible && !sent && !errors?.includes(true));
					expect(details.submitted()).toBe(sent);
					expect(details.checkedIn()).toBe(hasCheckedIn);
					expect(details.children()).toHaveLength(errors?.length ?? 0);
					expect(details.canSchedule()).toBe(!!errors?.length && !errors.includes(true));
					expect(details.slot()?.id).toBe(
						booked ? 'slot-1' : undefined,
					);
				},
			),
			{
				seed: 20261213,
				numRuns: 32,
				examples: [
					[[true], true, false, false],
					[[false], true, true, true],
					[undefined, false, true, false],
				],
			},
		);
	});

	it('refreshes at one minute until check-in, then starts over for the next shopper', async () => {
		vi.useFakeTimers();
		try {
			read.mockReturnValueOnce(of(registration()))
				.mockReturnValueOnce(throwError(() => ({ code: 'unavailable' })))
				.mockReturnValueOnce(of({ ...registration(), hasCheckedIn: true }))
				.mockReturnValue(of(registration('second')));
			const visible = observe(service.userRegistration$);
			const checked = observe(service.hasCheckedIn$);
			auth.next(identity('first'));
			await vi.advanceTimersByTimeAsync(59_999);
			expect(read).toHaveBeenCalledOnce();
			await vi.advanceTimersByTimeAsync(1);
			expect(read).toHaveBeenCalledTimes(2);
			expect(visible.at(-1)?.uid).toBe('first');
			await vi.advanceTimersByTimeAsync(60_000);
			expect(checked.at(-1)).toBe(true);
			expect(visible.at(-1)?.hasCheckedIn).toBe(true);
			document.dispatchEvent(new Event('visibilitychange'));
			window.dispatchEvent(new Event('online'));
			await vi.advanceTimersByTimeAsync(180_000);
			expect(read).toHaveBeenCalledTimes(3);
			auth.next(identity('second'));
			expect(checked.at(-1)).toBe(false);
			await vi.advanceTimersByTimeAsync(60_000);
			expect(read).toHaveBeenCalledTimes(5);
			expect(visible.at(-1)?.uid).toBe('second');
		} finally {
			vi.useRealTimers();
		}
	});

	it('rereads a changed draft and recovers a submitted ticket when the response is lost', async () => {
		const draft = { ...registration(), registrationSubmittedOn: undefined };
		read.mockReturnValueOnce(of({ ...draft, children: [] }))
			.mockReturnValueOnce(of(draft))
			.mockReturnValueOnce(of(registration()));
		const records = observe(service.userRegistration$);
		auth.next(identity('first'));
		expect(records.at(-1)?.children).toEqual([]);
		await service.saveDraftChild({ mutationId: 'add', child: child() });
		expect(records.at(-1)?.children).toHaveLength(1);
		functions.completeRegistration.mockRejectedValueOnce(new Error('lost reply'));
		await expect(service.completeRegistration({ mutationId: 'submit' })).rejects.toThrow('lost reply');
		expect(records.at(-1)?.registrationSubmittedOn).toEqual(registration().registrationSubmittedOn);
		expect(functions.completeRegistration).toHaveBeenCalledOnce();
	});

	it('releases reads on last unsubscribe and on service destruction', () => {
		observe(service.userRegistration$);
		observe(service.registrationComplete$);
		auth.next(identity('first'));
		subscriptions.unsubscribe();
		expect(snapshot.observed).toBe(false);
		subscriptions = new Subscription();
		observe(service.userRegistration$);
		expect(read).toHaveBeenCalledTimes(2);
		expect(snapshot.observed).toBe(true);
		TestBed.resetTestingModule();
		expect(snapshot.observed).toBe(false);
	});

	it.each(['late', 'failed'])(
		'shares QR downloads, ignores a %s response and recovers for the next user',
		async (mode) => {
			const pending = deferred<string>();
			getQr.mockReturnValueOnce(pending.promise);
			const url = TestBed.runInInjectionContext(() => ticketImage(new RegistrationDetails().record));
			auth.next(identity('first'));
			snapshot.next({ ...registration(), qrCodeStoragePath: '' });
			TestBed.tick();
			expect(getQr).not.toHaveBeenCalled();
			snapshot.next(registration());
			TestBed.tick();
			expect(url()).toBeUndefined();
			snapshot.next(registration());
			TestBed.tick();
			expect(getQr).toHaveBeenCalledExactlyOnceWith(
				'registrations/first/ticket.png',
			);
			if (mode === 'late') {
				auth.next(null);
				pending.resolve('old-ticket');
			} else pending.reject(new Error('offline'));
			TestBed.tick();
			await TestBed.inject(ApplicationRef).whenStable();
			expect(url()).toBeUndefined();
			auth.next(identity('second'));
			snapshot.next(registration('second'));
			TestBed.tick();
			await TestBed.inject(ApplicationRef).whenStable();
			expect(url()).toBe('ticket-url');
			expect(getQr).toHaveBeenLastCalledWith('registrations/second/ticket.png');
		},
	);

	it('preserves mutation IDs, calendar birthdays and the reviewed appointment instant', async () => {
		const slot = {
			dateTime: new Date('2026-12-10T18:00:00Z'),
			programYear: 2026,
			maxSlots: 10,
			enabled: true,
		};
		const birthdays = fc.date({
			min: new Date('2015-01-01'),
			max: new Date('2025-12-31'),
			noInvalidDate: true,
		});
		await fc.assert(
			fc.asyncProperty(fc.uuid(), birthdays, async (mutationId, date) => {
				vi.clearAllMocks();
				const day = date.toISOString().slice(0, 10);
				const dateOfBirth = new Date(day);
				const save = { mutationId, child: { ...child(), dateOfBirth } };
				await service.saveDraftChild(save);
				expect(
					functions.saveDraftChild,
				).toHaveBeenCalledExactlyOnceWith({
					mutationId,
					child: {
						id: 7,
						firstName: 'Taylor',
						lastName: 'Smith',
						dateOfBirth: day,
						toyType: ToyType.boy,
					},
				});
				const remove = {
					mutationId: 'delete-' + mutationId,
					childId: 7,
				};
				await service.deleteDraftChild(remove);
				expect(
					functions.deleteDraftChild,
				).toHaveBeenCalledExactlyOnceWith(remove);
				const choice = {
					mutationId: 'slot-' + mutationId,
					slotId: 'slot-1',
				};
				await service.setDraftAppointment(choice);
				expect(
					functions.setDraftAppointment,
				).toHaveBeenCalledExactlyOnceWith(choice);
				const submit = { mutationId: 'submit-' + mutationId };
				await service.completeRegistration(submit);
				expect(
					functions.completeRegistration,
				).toHaveBeenCalledExactlyOnceWith(submit);
				const reschedule = 'change-' + mutationId;
				await service.changeRegistrationDateTime(
					{ ...slot, id: 'slot-2' },
					reschedule,
				);
				expect(
					functions.changeRegistrationDateTime,
				).toHaveBeenCalledExactlyOnceWith({
					mutationId: reschedule,
					slotId: 'slot-2',
					reviewedDateTime: slot.dateTime.toISOString(),
				});
			}),
			{
				seed: 20261213,
				numRuns: 20,
				examples: [
					['save-0001', new Date('2017-03-04')],
					['save-0002', new Date('2020-02-29')],
				],
			},
		);
		await service.undoRegistration('cancel-client-1');
		expect(functions.undoRegistration).toHaveBeenCalledWith({
			mutationId: 'cancel-client-1',
		});
		await expect(
			service.saveDraftChild({
				mutationId: 'bad-child',
				child: { ...child(), id: undefined },
			}),
		).rejects.toThrow('Child ID is required.');
		await expect(
			service.changeRegistrationDateTime(slot, 'reschedule-client-1'),
		).rejects.toThrow('Appointment ID is required.');
	});
	it('keeps the original ticket until cancellation succeeds and always shows a later booking', async () => {
		const completed = observe(service.registrationCompleteResolved$);
		const visible = observe(service.userRegistration$);
		const guard = TestBed.runInInjectionContext(
			() => new RegistrationCompleteGuard(),
		);
		const cancel = functions.undoRegistration;
		let shopper = 0;
		await fc.assert(
			fc.asyncProperty(
				fc.boolean(),
				fc.integer({ min: 1, max: 1000000000 }),
				async (retry, delay) => {
					const uid = 'shopper-' + ++shopper;
					const original = registration(uid);
					auth.next(identity(uid));
					snapshot.next(original);
					expect(completed.at(-1)).toBe(true);
					const id = 'cancel-' + delay;
					if (retry) {
						cancel.mockRejectedValueOnce(
							new Error('Failed before commit'),
						);
						await expect(
							service.undoRegistration(id),
						).rejects.toThrow('Failed before commit');
						expect(completed.at(-1)).toBe(true);
					}
					await service.undoRegistration(id, retry);
					expect(completed.at(-1)).toBe(false);
					expect(await firstValueFrom(guard.canActivate())).toBe(
						true,
					);
					expect(visible.at(-1)?.dateTimeSlot).toBeUndefined();
					expect(visible.at(-1)?.children).toHaveLength(1);
					expect(visible.at(-1)?.qrCodeStoragePath).toBe(
						original.qrCodeStoragePath,
					);
					snapshot.next(registration(uid));
					expect(completed.at(-1)).toBe(false);
					snapshot.next({
						...original,
						registrationSubmittedOn: undefined,
						dateTimeSlot: undefined,
					});
					expect(completed.at(-1)).toBe(false);
					snapshot.next({
						...original,
						registrationSubmittedOn: new Date(
							Date.parse('2026-11-01T12:00:00Z') + delay,
						),
					});
					expect(completed.at(-1)).toBe(true);
				},
			),
			{
				seed: 20261213,
				numRuns: 20,
				examples: [
					[true, 1],
					[false, 86400000],
				],
			},
		);
	});
	it('does not dispatch a cancellation if identity changes while registration state resolves', async () => {
		observe(service.userRegistration$);
		auth.next(identity('first'));
		snapshot.next(registration());
		const cancellation = service.undoRegistration('cancel-before-dispatch');
		auth.next(identity('second'));
		snapshot.next(registration('second'));
		await expect(cancellation).rejects.toThrow('Account changed');
		expect(functions.undoRegistration).not.toHaveBeenCalled();
	});

	it('stops a cancellation if the last read resolves just as another shopper signs in', async () => {
		auth.next(identity('first'));
		const cancellation = service.undoRegistration('last-read-cancel');
		snapshot.next(registration('first'));
		expect(snapshot.observed).toBe(false);
		auth.next(identity('second'));
		await expect(cancellation).rejects.toThrow('Account changed');
		expect(functions.undoRegistration).not.toHaveBeenCalled();
	});

	it('discards an old notice after the last view closes and the same customer signs back in', async () => {
		const pending = deferred<unknown>();
		createAlert.mockReturnValueOnce(pending.promise);
		observe(service.userRegistration$);
		auth.next(identity('first'));
		snapshot.next(undefined);
		await vi.waitFor(() => expect(createAlert).toHaveBeenCalledOnce());
		subscriptions.unsubscribe();
		auth.next(null);
		auth.next(identity('first'));
		pending.resolve({ present, dismiss: vi.fn(), remove: vi.fn(), onDidDismiss: vi.fn() });
		await pending.promise;
		expect(present).not.toHaveBeenCalled();
		subscriptions = new Subscription();
		observe(service.userRegistration$);
		snapshot.next(undefined);
		await vi.waitFor(() => expect(present).toHaveBeenCalledOnce());
	});

	it('closes an open missing-registration notice even after the last view unsubscribes', async () => {
		const closed = deferred<void>();
		const dismiss = vi.fn().mockImplementation(() => closed.resolve());
		createAlert.mockResolvedValueOnce({ present, dismiss, onDidDismiss: () => closed.promise });
		observe(service.userRegistration$);
		auth.next(identity('first'));
		snapshot.next(undefined);
		await vi.waitFor(() => expect(present).toHaveBeenCalledOnce());
		subscriptions.unsubscribe();
		auth.next(identity('second'));
		expect(dismiss).toHaveBeenCalledOnce();
	});

	it('ignores an old cancellation response after the signed-in identity changes', async () => {
		const completed = observe(service.registrationCompleteResolved$);
		auth.next(identity('first'));
		snapshot.next(registration());
		const response = deferred<{ data: true }>();
		functions.undoRegistration.mockReturnValueOnce(response.promise);
		const cancellation = service.undoRegistration('cancel-client-1');
		await vi.waitFor(() =>
			expect(functions.undoRegistration).toHaveBeenCalledOnce(),
		);
		auth.next(identity('second'));
		snapshot.next(registration('second'));
		response.resolve({ data: true });
		await cancellation;
		expect(completed.at(-1)).toBe(true);
		auth.next(identity('first'));
		snapshot.next(registration());
		expect(completed.at(-1)).toBe(true);
	});

	it.each([
		['en', en],
		['es', es],
	] as const)(
		'reports missing and unreadable records once per identity in %s and recovers',
		async (language, catalog) => {
			TestBed.inject(TranslateService).use(language);
			const visible = observe(service.userRegistration$);
			const expected = {
				header: catalog.REGISTRATION_UNAVAILABLE.TITLE,
				message: catalog.REGISTRATION_UNAVAILABLE.MESSAGE,
				buttons: [catalog.COMMON.OK],
			};
			expect(createAlert).not.toHaveBeenCalled();
			for (const reason of ['missing', 'unreadable']) {
				auth.next(null);
				if (reason === 'unreadable')
					read.mockReturnValueOnce(
						throwError(() => new Error(reason)),
					);
				auth.next(identity(reason));
				if (reason === 'missing') {
					expect(createAlert).not.toHaveBeenCalled();
					snapshot.next(undefined);
					snapshot.next(undefined);
				}
				await vi.waitFor(() =>
					expect(present).toHaveBeenCalledTimes(
						reason === 'missing' ? 1 : 2,
					),
				);
				expect(log).toHaveBeenLastCalledWith(
					'registration_record_unavailable',
					{ reason },
				);
				expect(visible.at(-1)).toBeUndefined();
				expect(createAlert).toHaveBeenLastCalledWith(expected);
				if (reason === 'missing') {
					snapshot.next(registration(reason));
					expect(visible.at(-1)?.uid).toBe(reason);
				}
			}
			auth.next(identity('second'));
			snapshot.next(registration('second'));
			expect(visible.at(-1)?.uid).toBe('second');
			auth.next(null);
			expect(createAlert).toHaveBeenCalledTimes(2);
			expect(log).toHaveBeenCalledTimes(2);
		},
	);

	it('resets cooperating auth and registration services on logout(false), external sign-out, and direct switches', async () => {
		const realAuth = TestBed.inject(AuthService);
		const access = TestBed.inject(StaffAccess);
		const details = TestBed.runInInjectionContext(() => new RegistrationDetails());
		const qrCode = TestBed.runInInjectionContext(() => ticketImage(details.record));
		const complete = observe(service.registrationComplete$);
		const latest = (): unknown[] => [
			realAuth.currentUser()?.uid ?? null, access.roles(), access.isAdmin(), access.isOwner(), access.isCheckin(),
			details.record(), details.children(), details.slot(), qrCode(), complete.at(-1),
			details.submitted(), details.checkedIn(),
		];
		const neutral = [null, [], false, false, false, undefined, [], undefined, undefined, false, false, undefined];
		const admin = {
			...identity('first'),
			getIdTokenResult: async () => ({
				claims: { owner: true, roles: ['admin', 'checkin'] },
			}),
		} as unknown as FirebaseUser;
		auth.next(admin);
		snapshot.next({ ...registration(), hasCheckedIn: true });
		TestBed.tick();
		await vi.waitFor(() => expect(latest()[8]).toBe('ticket-url'));
		expect(latest()[2]).toBe(true);
		await realAuth.logout(false);
		expect(latest()).toEqual(neutral);
		const reopened = TestBed.runInInjectionContext(() => new RegistrationDetails());
		expect(reopened.record()).toBeUndefined();
		expect(reopened.children()).toEqual([]);
		expect(TestBed.runInInjectionContext(() => ticketImage(reopened.record))()).toBeUndefined();
		expect(observe(service.registrationComplete$).at(-1)).toBe(false);
		auth.next(admin);
		snapshot.next(registration());
		await vi.waitFor(() => expect(latest()[2]).toBe(true));
		auth.next(identity('second'));
		expect(latest()).toEqual(['second', ...neutral.slice(1)]);
		snapshot.next(registration('second'));
		TestBed.tick();
		await vi.waitFor(() => expect(latest()[8]).toBe('ticket-url'));
		expect(latest()[2]).toBe(false);
		auth.next(null);
		expect(latest()).toEqual(neutral);
		expect(createAlert).not.toHaveBeenCalled();
	});

	it('ignores a late registration promise from a previous identity', async () => {
		const old = deferred<Registration>();
		read.mockReturnValueOnce(from(old.promise)).mockReturnValue(snapshot);
		const values = observe(service.userRegistration$);
		auth.next(identity('a'));
		auth.next(identity('b'));
		old.resolve(registration('a'));
		await Promise.resolve();
		expect(values.at(-1)).toBeUndefined();
		snapshot.next(registration('b'));
		expect(values.at(-1)?.uid).toBe('b');
		expect(values.some((value) => value?.uid === 'a')).toBe(false);
	});
	it('does not present a pending missing-record alert after sign-out', async () => {
		const alert = deferred<unknown>();
		createAlert.mockReturnValueOnce(alert.promise);

		observe(service.userRegistration$);
		auth.next(identity('a'));
		snapshot.next(undefined);
		await vi.waitFor(() => expect(createAlert).toHaveBeenCalledOnce());
		auth.next(null);
		alert.resolve({ present, dismiss: vi.fn().mockResolvedValue(true), remove: vi.fn() });
		await Promise.resolve();
		expect(present).not.toHaveBeenCalled();
	});
	it('does not hide a newer booking when recovering an older cancellation receipt', async () => {
		const visible = observe(service.userRegistration$);
		auth.next(identity('first'));
		snapshot.next({
			...registration(),
			registrationSubmittedOn: new Date('2026-11-03T12:00:00Z'),
		});
		await service.undoRegistration('original-cancellation', true);
		expect(functions.undoRegistration).toHaveBeenCalledWith({
			mutationId: 'original-cancellation',
		});
		expect(visible.at(-1)?.registrationSubmittedOn).toEqual(
			new Date('2026-11-03T12:00:00Z'),
		);
	});
	it.each(['missing', 'incomplete', 'denied'])(
		'recovers once from the %s state and keeps only the current request',
		async reason => {
			const visible = observe(service.userRegistration$);
			const original = new Subject<Registration | undefined>();
			read.mockReturnValueOnce(original);
			functions.resumeAccountSetup.mockResolvedValue({ data: 'first' });
			auth.next(identity('first'));
			if (reason === 'denied') original.error(new Error('permission-denied'));
			else original.next(reason === 'missing' ? undefined : { ...registration(), qrCodeGeneratedOn: false });

			await vi.waitFor(() => expect(snapshot.observed).toBe(true));
			expect(original.observed).toBe(false);
			expect(visible.at(-1)).toBeUndefined();
			snapshot.next({ ...registration(), qrCodeGeneratedOn: new Date() });
			expect(visible.at(-1)?.uid).toBe('first');
			snapshot.next({ ...registration(), hasCheckedIn: true });
			expect(visible.at(-1)?.hasCheckedIn).toBe(true);
			expect(functions.resumeAccountSetup).toHaveBeenCalledOnce();
			expect(createAlert).not.toHaveBeenCalled();
		},
	);
});
