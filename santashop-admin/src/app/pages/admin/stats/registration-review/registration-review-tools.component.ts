import { ReviewActions, reviewActionLabels } from './review-actions';
import { afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { REGISTRATION_REVIEW_REASON_CODES } from '@santashop/models';
import { reasonLabels } from '../../../../shared/helpers/review-reasons';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { type ReviewCaseRegistration, type ReviewClaims, type ReviewMutationAction } from './registration-review-reader';

@Component({
	selector: 'admin-registration-review-tools',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AdminTextPipe, NgTemplateOutlet],
	templateUrl: './registration-review-tools.component.html',
	styleUrl: './registration-review-tools.component.scss',
})
export class RegistrationReviewToolsComponent {
	public readonly caseId = input.required<string>();
	public readonly record = input.required<ReviewCaseRegistration>();
	public readonly claims = input<ReviewClaims>();
	public readonly updated = output<string>();
	private readonly dialog =
		viewChild<ElementRef<HTMLDialogElement>>('actionDialog');

	protected readonly review = new ReviewActions(
		this.caseId, this.record, this.claims,
		() => this.dialog()?.nativeElement.close(), (message) => this.updated.emit(message),
	);

	constructor() {
		afterRenderEffect(() => {
			// Escape followed immediately by Enter can reuse the same closed element.
			const dialog = this.dialog()?.nativeElement;
			if (this.review.prompt() && dialog && !dialog.open) dialog.showModal();
		});
	}

	public readonly labels = reviewActionLabels;
	public readonly actionHelp: Record<ReviewMutationAction, string> = {
		contact:
			'Queue an email to ask this shopper for more information. This does not change either registration. If the review is still open, its status changes to Waiting for shopper.',
		editChild:
			'Correct this child’s name or birth date on this registration only. No email is sent.',
		removeChild:
			'Remove this child from this registration only. No email is sent.',
		restoreChild:
			'Add this child back to this registration only. No email is sent.',
		disable:
			'Stop this shopper from using the registration site without canceling their appointment or blocking their email for future seasons.',
		enable: 'Restore access to the registration site. This does not remove an email block.',
		cancel: 'Cancel this shopper’s current appointment. The registration stays in the system for staff to review.',
		reinstate:
			'Put this canceled registration back on the schedule if the original appointment is still available.',
		blacklist:
			'Block this email from registering this season and in future seasons, and disable the shopper’s sign-in. This does not cancel their appointment.',
		unblacklist:
			'Allow this email to be used for registration again. This does not turn sign-in back on. Ask an administrator to check sign-in separately.',
	};
	public readonly confirmLabels: Record<ReviewMutationAction, string> = {
		...reviewActionLabels,
		contact: 'Queue email',
		editChild: 'Save child details',
		removeChild: 'Remove child',
		restoreChild: 'Restore child',
	};
	public readonly reasonLabels = reasonLabels;
	public readonly reasonChoices = REGISTRATION_REVIEW_REASON_CODES;
	public readonly replyTo = 'president@denversantaclausshop.org';

	public actionLabel(option: { action: ReviewMutationAction }): string {
		return this.labels[option.action];
	}

	protected readonly childFields = [
		{ label: 'First name', type: 'text', max: 80, value: this.review.firstName },
		{ label: 'Last name', type: 'text', max: 80, value: this.review.lastName },
		{ label: 'Birth date', type: 'date', max: null, value: this.review.birthDate },
	];
}
