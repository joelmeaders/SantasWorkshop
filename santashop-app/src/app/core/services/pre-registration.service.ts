import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AlertController } from '@ionic/angular/standalone';
import { TranslateService } from '@ngx-translate/core';
import {
	BehaviorSubject, Observable, catchError, combineLatest, defer, distinctUntilChanged, exhaustMap, filter,
	firstValueFrom, map, of, shareReplay, startWith, switchMap, tap,
} from 'rxjs';
import { DateTimeSlot, Registration, Child, COLLECTION_SCHEMA } from '@santashop/models';
import {
	AuthService, AnalyticsWrapper, FireRepoLite, FunctionsWrapper,
	HttpsCallableResult, dateToCalendarString, timestampDateFix,
} from '@santashop/core';
import { QrCodeService } from './qrcode.service';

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
	return { uid: registration.uid, submittedOn: timestampDateFix(registration.registrationSubmittedOn).getTime() };
}

function normalizeRegistration(record: Registration): Registration {
	const slot = record.dateTimeSlot;
	return {
		...record,
		children: record.children?.map((child) => ({ ...child, dateOfBirth: timestampDateFix(child.dateOfBirth) })),
		dateTimeSlot: slot && { ...slot, dateTime: slot.dateTime && timestampDateFix(slot.dateTime) },
	};
}

function hasBooking(record: Registration): boolean {
	return !!record.children?.length && !!record.dateTimeSlot?.dateTime;
}

@Injectable({ providedIn: 'root' })
export class PreRegistrationService {
	private readonly fireRepo = inject(FireRepoLite);
	private readonly authService = inject(AuthService);
	private readonly qrCodeService = inject(QrCodeService);
	private readonly afFunctions = inject(FunctionsWrapper);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly alertController = inject(AlertController);
	private readonly translate = inject(TranslateService);
	private readonly destroyRef = inject(DestroyRef);
	private hasReportedUnavailableRegistration = false;
	private activeUnavailableAlert?: Awaited<ReturnType<AlertController['create']>>;
	private registrationUid?: string;
	private registrationVersion = 0;
	private cancellationIntent?: { mutationId: string; version: number; ticket: Ticket };
	private readonly acknowledgedCancellation$ = new BehaviorSubject<Ticket | undefined>(undefined);

	private readonly serverState$ = this.authService.currentUser$.pipe(
		map((user) => user?.uid),
		distinctUntilChanged(),
		switchMap((uid) => {
			if (uid !== this.registrationUid) {
				this.registrationUid = uid;
				this.registrationVersion++;
				this.cancellationIntent = undefined;
				void this.activeUnavailableAlert?.dismiss();
				this.activeUnavailableAlert = undefined;
				this.hasReportedUnavailableRegistration = false;
			}
			return uid ? this.readRegistration(uid) : of<RegistrationState>({ loading: false });
		}),
		takeUntilDestroyed(this.destroyRef),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	private readRegistration(uid: string): Observable<RegistrationState> {
		const record$ = defer(() =>
			this.fireRepo.collection<Registration>(COLLECTION_SCHEMA.registrations).read(uid, 'uid'),
		);
		let setupAttempted = false;
		let reason: 'missing' | 'unreadable' = 'missing';
		return record$.pipe(
			catchError(() => {
				reason = 'unreadable';
				return of(undefined);
			}),
			exhaustMap((record) => {
				if (record && record.qrCodeGeneratedOn !== false) return of(record);
				if (setupAttempted) return of(undefined);
				setupAttempted = true;
				return defer(() => this.afFunctions.resumeAccountSetup()).pipe(
					switchMap(() => record$),
					catchError(() => of(undefined)),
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
	public readonly registrationSubmitted$ = this.userRegistration$.pipe(map((record) => !!record?.registrationSubmittedOn));
	public readonly hasCheckedIn$ = this.userRegistration$.pipe(map((record) => !!record?.hasCheckedIn));
	public readonly children$ = this.userRegistration$.pipe(map((record) => record?.children ?? []));
	public readonly childCount$ = this.children$.pipe(map((children) => children.length));
	public readonly noErrorsInChildren$ = this.children$.pipe(map((children) => children.every((child) => !child.error)));
	public readonly dateTimeSlot$ = this.userRegistration$.pipe(
		map((record) => record?.dateTimeSlot as DateTimeSlot | undefined),
	);
	public readonly qrCode$ = this.userRegistration$.pipe(
		map((record) => record?.qrCodeStoragePath),
		distinctUntilChanged(),
		switchMap((path) => path
			? defer(() => this.qrCodeService.registrationQrCodeUrl(path)).pipe(
				catchError(() => of(undefined)), startWith(undefined),
			)
			: of(undefined)),
		takeUntilDestroyed(this.destroyRef),
		shareReplay({ bufferSize: 1, refCount: true }),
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
		const version = this.registrationVersion;
		const { registration } = await state;
		if (!this.isCurrent(version)) throw new Error('Account changed before cancellation.');
		if (!recovering) {
			const ticket = submittedTicket(registration);
			if (ticket) this.cancellationIntent = { mutationId, version, ticket };
		}
		const intent = this.cancellationIntent;
		const result = await this.afFunctions.undoRegistration({ mutationId });
		if (result.data === true && intent?.mutationId === mutationId && this.isCurrent(intent.version)) {
			this.acknowledgedCancellation$.next(intent.ticket);
		}
		return result;
	}

	public changeRegistrationDateTime(slot: DateTimeSlot, mutationId: string): Promise<HttpsCallableResult<true>> {
		if (!slot.id) return Promise.reject(new Error('Appointment ID is required.'));
		return this.afFunctions.changeRegistrationDateTime({
			mutationId, slotId: slot.id, reviewedDateTime: slot.dateTime.toISOString(),
		});
	}

	public isRegistrationComplete(registration: Registration): boolean {
		return hasBooking(registration) && !!registration.registrationSubmittedOn;
	}

	public isRegistrationReadyToSubmit(registration: Registration): boolean {
		return hasBooking(registration) && !registration.registrationSubmittedOn;
	}

	public get currentIdentityKey(): string | undefined {
		return `${this.registrationVersion}:${this.registrationUid ?? ''}`;
	}

	private isCurrent(version: number): boolean {
		return version === this.registrationVersion && !this.destroyRef.destroyed;
	}

	private async reportUnavailableRegistration(reason: 'missing' | 'unreadable'): Promise<void> {
		if (this.hasReportedUnavailableRegistration) return;
		this.hasReportedUnavailableRegistration = true;
		this.analytics.logEventWithParams('registration_record_unavailable', { reason });

		const version = this.registrationVersion;
		const text = await firstValueFrom(this.translate.get([
			'REGISTRATION_UNAVAILABLE.TITLE', 'REGISTRATION_UNAVAILABLE.MESSAGE', 'COMMON.OK',
		]));
		if (!this.isCurrent(version)) return;
		const alert = await this.alertController.create({
			header: text['REGISTRATION_UNAVAILABLE.TITLE'],
			message: text['REGISTRATION_UNAVAILABLE.MESSAGE'],
			buttons: [text['COMMON.OK']],
		});
		if (!this.isCurrent(version)) return;
		this.activeUnavailableAlert = alert;
		await alert.present();
	}
}
