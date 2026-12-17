import { type Signal, computed, inject, signal } from '@angular/core';
import { of } from 'rxjs';
import { parseCalendarDate, isRegistrationReviewChildAction, isRegistrationReviewReason } from '@santashop/models';
import {
	REGISTRATION_REVIEW_READER, ReviewWrite, canReadRegistrationReview, isRemoved, type ReviewCaseChild, type ReviewCaseRegistration,
	type ReviewClaims, type ReviewMutationAction, type ReviewMutationRequest, type ReviewMutationResult,
} from './registration-review-reader';

export const reviewActionLabels: Record<ReviewMutationAction, string> = {
	contact: 'Contact shopper',
	editChild: 'Edit child',
	removeChild: 'Remove child from registration',
	restoreChild: 'Restore child to registration',
	disable: 'Disable shopper access',
	enable: 'Restore shopper access',
	cancel: 'Cancel registration',
	reinstate: 'Reinstate registration',
	blacklist: 'Block email for future seasons',
	unblacklist: 'Remove email block',
};

interface ActionOption {
	readonly caseId: string;
	readonly action: ReviewMutationAction;
	readonly record: ReviewCaseRegistration;
	readonly child?: ReviewCaseChild;
}

function actionFeedback(result: ReviewMutationResult): string {
	const queued = result.notification === 'queued';
	if (result.authAccess === 'requires-manual-review') {
		return queued
			? 'Email block removed. Shopper email queued. Verify sign-in separately.'
			: 'Email block removed. Verify sign-in separately.';
	}
	return queued ? 'Action recorded. Shopper email queued.' : 'Action recorded. No shopper email was requested.';
}

export class ReviewActions {
	constructor(
		private readonly caseId: Signal<string>,
		private readonly record: Signal<ReviewCaseRegistration>,
		private readonly claims: Signal<ReviewClaims | undefined>,
		private readonly dismissDialog: () => void,
		private readonly updated: (message: string) => void,
	) {}

	private readonly reader = inject(REGISTRATION_REVIEW_READER, { optional: true });
	private readonly submit = new ReviewWrite();
	public readonly isChildAction = isRegistrationReviewChildAction;
	public readonly prompt = signal<ActionOption | null>(null);
	public readonly reason = signal('');
	public readonly notify = signal(false);
	public readonly message = signal('');
	public readonly firstName = signal('');
	public readonly lastName = signal('');
	public readonly birthDate = signal('');
	public readonly pending = this.submit.pending;
	public readonly error = signal('');
	private readonly attempt = signal<{ key: string; mutationId: string } | null>(null);

	public readonly steps = computed(() =>
		this.options(['contact', 'editChild', 'removeChild', 'disable', 'cancel', 'blacklist']),
	);
	public readonly recovery = computed(() => this.options(['restoreChild', 'enable', 'reinstate', 'unblacklist']));
	public readonly registrationSteps = computed(() => this.steps().filter((option) => !option.child));
	public readonly registrationRecovery = computed(() => this.recovery().filter((option) => !option.child));
	public readonly childActions = computed(() => {
		const grouped = new Map<ReviewCaseChild, ActionOption[]>();
		for (const option of [...this.steps(), ...this.recovery()]) {
			if (!option.child) continue;
			const options = grouped.get(option.child);
			if (options) options.push(option);
			else grouped.set(option.child, [option]);
		}
		return [...grouped].map(([child, options]) => ({ child, options }));
	});
	public readonly canConfirm = computed(() => {
		const option = this.prompt();
		if (!option || this.pending() || !isRegistrationReviewReason(option.action, this.reason())) return false;
		return option.action !== 'editChild' || (!!this.firstName().trim() && !!this.lastName().trim() &&
			!!parseCalendarDate(this.birthDate()));
	});

	private options(actions: readonly ReviewMutationAction[]): ActionOption[] {
		if (!this.reader?.performAction || !canReadRegistrationReview(this.claims())) return [];
		const record = this.record();
		if (!record?.expectedRevision) return [];

		const caseId = this.caseId();
		const choices: ActionOption[] = [];
		for (const action of actions) {
			if (!record.availableActions?.includes(action) || (action === 'contact' && !record.email)) continue;
			if (!this.isChildAction(action)) {
				choices.push({ caseId, action, record });
				continue;
			}
			for (const child of record.children) {
				if (child.childIndex !== undefined && isRemoved(child) === (action === 'restoreChild')) {
					choices.push({ caseId, action, record, child });
				}
			}
		}
		return choices;
	}

	public open(option: ActionOption): void {
		if (this.pending()) return;
		this.prompt.set(option);
		this.reason.set(option.action === 'enable' ? 'reviewed-and-cleared' : '');
		this.notify.set(option.action === 'contact');
		this.message.set('');
		this.error.set('');
		this.attempt.set(null);
		this.firstName.set(option.child?.firstName ?? '');
		this.lastName.set(option.child?.lastName ?? '');
		this.birthDate.set(option.child?.birthDate ?? '');
	}

	public close(): void {
		if (!this.pending()) this.dismiss();
	}

	private dismiss(): void {
		this.dismissDialog();
		this.attempt.set(null);
		this.prompt.set(null);
	}

	public confirm(): void {
		const option = this.prompt();
		const reader = this.reader;
		const current = this.record();
		if (!option || !reader?.performAction || !this.canConfirm()) return;
		if (!this.sameTarget(option) ||
			!current.expectedRevision || current.expectedRevision !== option.record.expectedRevision ||
			!current.availableActions?.includes(option.action)) {
			this.error.set('Registration changed. Close this dialog and reload the case.');
			return;
		}
		const notification = !this.isChildAction(option.action) && (option.action === 'contact' || this.notify());
		if (notification && !current.email) return;
		const customMessage = this.message().trim();
		const request: Omit<ReviewMutationRequest, 'mutationId'> = {
			caseId: option.caseId,
			registrationId: current.id,
			expectedRevision: current.expectedRevision,
			action: option.action,
			reason: this.reason(),
			...(notification ? { notification: {
				recipient: current.email, ...(customMessage ? { customMessage } : {}),
			} } : {}),
			...(option.child?.childIndex !== undefined ? { childIndex: option.child.childIndex } : {}),
			...(option.action === 'editChild' ? { child: {
				firstName: this.firstName().trim(), lastName: this.lastName().trim(), birthDate: this.birthDate(),
			} } : {}),
		};
		const key = JSON.stringify(request);
		const previous = this.attempt();
		const mutationId = previous?.key === key ? previous.mutationId : crypto.randomUUID();
		this.attempt.set({ key, mutationId });
		const submission = { ...request, mutationId };
		this.error.set('');
		this.submit.run(
			() => reader.performAction?.(submission) ?? of(),
			(result) => {
				this.dismiss();
				if (this.sameTarget(option)) this.updated(actionFeedback(result));
			},
			(failure) => {
				if (!this.sameTarget(option)) return this.dismiss();
				this.error.set(option.action === 'blacklist' && this.blockActive(failure)
					? 'The email block is active, but sign-in restriction could not be verified. Retry the same request without changing it.'
					: 'The action was not confirmed. Retry unchanged to check the same request, or close and reload the case.');
			},
		);
	}

	private sameTarget({ caseId, record }: ActionOption): boolean {
		return canReadRegistrationReview(this.claims()) && this.caseId() === caseId && this.record().id === record.id;
	}

	private blockActive(failure: unknown): boolean {
		if (!failure || typeof failure !== 'object' || !('details' in failure))
			return false;
		const details = failure.details;
		return (
			!!details &&
			typeof details === 'object' &&
			'reviewActionState' in details &&
			details.reviewActionState === 'block-active-auth-unverified'
		);
	}
}
