import { computed, effect, inject, linkedSignal, resource, type Signal } from '@angular/core';
import { AppStateService, AuthService } from '@santashop/core/customer';
import {
	waitingListState, type DateTimeSlot, type Registration, type WaitingListSource, type WaitingListState,
} from '@santashop/models';
import { availableAppointments } from '../pre-registration/appointment-availability';
import { WaitingListService } from './waiting-list.service';

interface WaitingListInputs {
	source: Signal<WaitingListSource>;
	registration: Signal<Registration | undefined>;
	slots: Signal<DateTimeSlot[] | undefined>;
	dataError: Signal<boolean>;
}

export class WaitingList {
	private readonly service = inject(WaitingListService);
	private readonly settings = inject(AppStateService).waitingListSettings;
	private readonly identity = inject(AuthService).session;
	private readonly openings = availableAppointments(this.inputs.slots).slots;
	private readonly local = computed(() => this.inputs.source() === 'overview');
	private readonly session = computed(() => ({
		uid: this.identity()?.uid, source: this.inputs.source(), settings: this.settings(),
	}));
	private readonly remote = resource({
		params: () => !this.local() && this.session().uid ? this.session() : undefined,
		loader: () => this.service.read(),
	});
	private readonly override = linkedSignal({
		source: this.session,
		computation: (): boolean | undefined => undefined,
	});
	private readonly request = linkedSignal({
		source: this.session,
		computation: (): { active: boolean; mutationId: string } | undefined => undefined,
	});
	private readonly result = linkedSignal({
		source: this.session,
		computation: (): 'idle' | 'busy' | 'failed' | 'saved' => 'idle',
	});
	public readonly consent = linkedSignal({ source: this.session, computation: () => false });
	public readonly busy = computed(() => this.result() === 'busy');
	public readonly saved = computed(() => this.result() === 'saved');
	public readonly state = computed<WaitingListState | undefined>(() => {
		if (!this.session().uid) return undefined;
		if (!this.local()) return this.remote.hasValue() ? this.remote.value() : undefined;
		const registration = this.inputs.registration();
		if (!registration) return undefined;
		const loaded = !this.inputs.dataError() && this.inputs.slots() !== undefined;
		const state = waitingListState(registration, this.settings(), loaded && this.openings().length > 0, this.override());
		// A failed or pending availability read is never evidence of a full schedule.
		return state.canJoin && !loaded ? undefined : state;
	});
	private readonly awaitingData = computed(() => this.local() && this.settings().joiningEnabled && !this.state());
	public readonly error = computed(() =>
		this.result() === 'failed' || !!this.remote.error() || (this.awaitingData() && this.inputs.dataError()),
	);
	public readonly pending = computed(() => this.remote.isLoading() || (this.awaitingData() && !this.inputs.dataError()));

	public readonly visible = computed(() => {
		const state = this.state();
		return !!this.session().uid && !!(state?.active || state?.canJoin || this.pending() || this.error() || this.saved());
	});
	public readonly canChange = computed(() => {
		const state = this.state();
		return !this.busy() && !!(state?.active || (state?.canJoin && this.consent()));
	});

	constructor(
		private readonly inputs: WaitingListInputs,
		private readonly retry: () => void,
		private readonly membershipSettled: () => void,
	) {
		effect(() => {
			const record = this.inputs.registration();
			const active = this.override();
			// Once a booking or the refreshed membership arrives, the registration owns membership again.
			if (active !== undefined && (record?.waitingList?.active === active || record?.dateTimeSlot ||
				record?.registrationSubmittedOn || record?.hasCheckedIn)) this.override.set(undefined);
		});
	}

	public reload(): void {
		if (this.local()) this.retry();
		else this.remote.reload();
	}

	public async change(active: boolean): Promise<void> {
		const session = this.session();
		if (!this.canChange() || active === this.state()?.active) return;
		this.result.set('busy');
		const prior = this.request();
		const request = prior?.active === active ? prior : { active, mutationId: crypto.randomUUID() };
		this.request.set(request);
		try {
			await this.service.set({ ...request, source: session.source });
			if (session !== this.session()) return;
			this.result.set('saved');
			this.consent.set(false);
			this.request.set(undefined);
			if (this.local()) {
				this.override.set(active);
			} else {
				this.remote.set({
					active, canJoin: !active && this.settings().joiningEnabled, reason: active ? 'joined' : 'eligible',
				});
				this.remote.reload();
			}
		} catch {
			if (session === this.session()) this.result.set('failed');
		} finally {
			if (session === this.session() && this.local()) this.membershipSettled();
		}
	}
}
