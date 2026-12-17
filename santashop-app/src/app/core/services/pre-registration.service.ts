import { computed, DestroyRef, Injectable, inject } from '@angular/core';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RegistrationSession } from './registration-session';
import { TranslateService } from '@ngx-translate/core';
import {
	BehaviorSubject, Observable, catchError, combineLatest, defer, filter,
	firstValueFrom, map, of, shareReplay, startWith, switchMap, takeWhile, tap,
} from 'rxjs';
import { DateTimeSlot, Registration, Child, COLLECTION_SCHEMA, reviewedAppointment } from '@santashop/models';
import {
	type AuthSession, AnalyticsWrapper, FireRepoLite, FunctionsWrapper,
	HttpsCallableResult, dateToCalendarString, timestampToDate,
} from '@santashop/core';

interface RegistrationState {
	loading: boolean;
	registration?: Registration;
}

interface Ticket {
	uid: string;
	submittedOn: number;
}

function submittedTicket(registration?: Registration): Ticket | undefined {
	if (!registration?.uid || !registration.registrationSubmittedOn) return undefined;
	return { uid: registration.uid, submittedOn: timestampToDate(registration.registrationSubmittedOn).getTime() };
}

function normalizeRegistration(record: Registration): Registration {
	const slot = record.dateTimeSlot;
	return {
		...record,
		children: record.children?.map((child) => ({ ...child, dateOfBirth: child.dateOfBirth && timestampToDate(child.dateOfBirth) })),
		dateTimeSlot: slot && { ...slot, dateTime: slot.dateTime && timestampToDate(slot.dateTime) },
	};
}

function hasBooking(record: Registration): boolean {
	return !!record.children?.length && !!record.dateTimeSlot?.dateTime;
}

@Injectable({ providedIn: 'root' })
export class PreRegistrationService {
	private readonly fireRepo = inject(FireRepoLite);
	private readonly session = inject(RegistrationSession);
	private readonly afFunctions = inject(FunctionsWrapper);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly translate = inject(TranslateService);
	private readonly destroyRef = inject(DestroyRef);
	private unavailableNoticeKey?: AuthSession;
	private cancellationIntent?: { mutationId: string; key: AuthSession | undefined; ticket: Ticket };
	private readonly acknowledgedCancellation$ = new BehaviorSubject<Ticket | undefined>(undefined);

	private readonly serverState$ = this.session.uid$.pipe(
		switchMap(uid => uid ? this.readRegistration(uid) : of<RegistrationState>({ loading: false })),
		takeUntilDestroyed(this.destroyRef),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	private readRegistration(uid: string): Observable<RegistrationState> {
		let reason: 'missing' | 'unreadable' = 'missing';
		const record$ = defer(() =>
			this.fireRepo.collection<Registration>(COLLECTION_SCHEMA.registrations).read(uid, 'uid'),
		).pipe(
			map(record => record?.qrCodeGeneratedOn === false ? undefined : record),
			catchError(() => {
				reason = 'unreadable';
				return of(undefined);
			}),
		);

		return record$.pipe(
			// Release the original listener before setup starts a fresh one. Only attempt setup once.
			takeWhile(record => !!record, true),
			switchMap(record => {
				if (record) return of(record);
				return defer(() => this.afFunctions.resumeAccountSetup()).pipe(
					switchMap(() => record$),
					// An interrupted write can still finish even if the callable failed.
					catchError(() => reason === 'missing' ? record$.pipe(startWith(undefined)) : of(undefined)),
				);
			}),
			tap((record) => {
				if (!record) void this.reportUnavailableRegistration(reason);
			}),
			map((record) => ({ loading: false, registration: record && normalizeRegistration(record) })),
			catchError(() => {
				void this.reportUnavailableRegistration('unreadable');
				return of({ loading: false });
			}),
			startWith({ loading: true }),
		);
	}

	private readonly registrationState$ = combineLatest([this.serverState$, this.acknowledgedCancellation$]).pipe(
		map(([state, cancelled]) => {
			const { registration } = state;
			if (!registration || !cancelled || cancelled.uid !== registration.uid ||
				submittedTicket(registration)?.submittedOn !== cancelled.submittedOn) return state;

			// Only hide the cancelled ticket while the listener catches up. Keep a later booking visible.
			return {
				...state,
				registration: { ...registration, registrationSubmittedOn: undefined, dateTimeSlot: undefined },
			};
		}),
		takeUntilDestroyed(this.destroyRef),
	);

	/** Clear stale data immediately on an identity change. Only route decisions wait for the read. */
	public readonly userRegistration$ = this.registrationState$.pipe(map((state) => state.registration));
	private readonly resolved$ = this.registrationState$.pipe(filter((state) => !state.loading));
	public readonly registrationCompleteResolved$ = this.resolved$.pipe(
		map(({ registration }) => !!registration && this.isRegistrationComplete(registration)),
	);
	public readonly registrationComplete$ = this.userRegistration$.pipe(
		map((record) => !!record && this.isRegistrationComplete(record)),
	);

	public saveDraftChild(input: { mutationId: string; child: Child }): Promise<HttpsCallableResult<true>> {
		const { id, firstName, lastName, dateOfBirth, toyType } = input.child;
		if (id === undefined) return Promise.reject(new Error('Child ID is required.'));
		return this.afFunctions.saveDraftChild({
			mutationId: input.mutationId,
			child: { id, firstName, lastName, dateOfBirth: dateToCalendarString(dateOfBirth), toyType },
		});
	}

	public readonly deleteDraftChild: FunctionsWrapper['deleteDraftChild'] =
		(input) => this.afFunctions.deleteDraftChild(input);
	public readonly setDraftAppointment: FunctionsWrapper['setDraftAppointment'] =
		(input) => this.afFunctions.setDraftAppointment(input);
	public readonly completeRegistration: FunctionsWrapper['completeRegistration'] =
		(input) => this.afFunctions.completeRegistration(input);

	public async undoRegistration(mutationId: string, recovering = false): Promise<HttpsCallableResult<true>> {
		// Subscribing may synchronously establish the initial identity.
		const state = firstValueFrom(this.resolved$);
		const key = this.identity();
		const { registration } = await state;
		if (!this.session.isCurrent(key)) throw new Error('Account changed before cancellation.');
		if (!recovering) {
			const ticket = submittedTicket(registration);
			if (ticket) this.cancellationIntent = { mutationId, key, ticket };
		}
		const intent = this.cancellationIntent;
		const result = await this.afFunctions.undoRegistration({ mutationId });
		if (result.data === true && intent?.mutationId === mutationId && this.session.isCurrent(intent.key)) {
			this.acknowledgedCancellation$.next(intent.ticket);
		}
		return result;
	}

	public async changeRegistrationDateTime(slot: DateTimeSlot, mutationId: string): Promise<HttpsCallableResult<true>> {
		return this.afFunctions.changeRegistrationDateTime(reviewedAppointment(slot, mutationId));
	}

	public isRegistrationComplete(registration: Registration): boolean {
		return hasBooking(registration) && !!registration.registrationSubmittedOn;
	}

	public readonly identity = this.session.identity;

	private async reportUnavailableRegistration(reason: 'missing' | 'unreadable'): Promise<void> {
		const key = this.identity();
		if (this.unavailableNoticeKey === key) return;
		this.unavailableNoticeKey = key;
		this.analytics.logEventWithParams('registration_record_unavailable', { reason });
		const text = await firstValueFrom(this.translate.get([
			'REGISTRATION_UNAVAILABLE.TITLE', 'REGISTRATION_UNAVAILABLE.MESSAGE', 'COMMON.OK',
		]));
		await this.session.showNotice(key, {
			header: text['REGISTRATION_UNAVAILABLE.TITLE'],
			message: text['REGISTRATION_UNAVAILABLE.MESSAGE'],
			buttons: [text['COMMON.OK']],
		});
	}
}

/** A view owns its subscription. A cached route service must not keep Firestore listening after exit. */
export class RegistrationDetails {
	public readonly record = toSignal(inject(PreRegistrationService).userRegistration$);
	public readonly children = computed(() => this.record()?.children ?? []);
	public readonly slot = computed(() => this.record()?.dateTimeSlot as DateTimeSlot | undefined);
	public readonly submitted = computed(() => !!this.record()?.registrationSubmittedOn);
	public readonly checkedIn = computed(() => {
		const record = this.record();
		return record && !!record.hasCheckedIn;
	});
	public readonly canSchedule = computed(() => this.children().length > 0 && this.children().every(child => !child.error));
	public readonly canSubmit = computed(() => this.canSchedule() && !!this.slot()?.dateTime && !this.submitted());
}
