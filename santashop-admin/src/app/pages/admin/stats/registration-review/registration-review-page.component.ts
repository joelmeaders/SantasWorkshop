import { ReviewQueue } from './review-queue';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { ChangeDetectionStrategy, Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { RegistrationReviewComparisonComponent } from './registration-review-comparison.component';
import { reviewActionLabels } from './review-actions';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { type ReviewClaims, type ReviewQueueStatus } from './registration-review-reader';

const labels: Record<ReviewQueueStatus, string> = {
	new: 'New',
	'pending-shopper-response': 'Waiting for shopper',
	hold: 'On hold',
	resolved: 'Resolved',
};

@Component({
	selector: 'admin-registration-review-page',
	templateUrl: './registration-review-page.component.html',
	styleUrl: './registration-review-page.component.scss',
	imports: [AdminTextPipe, RegistrationReviewComparisonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegistrationReviewPageComponent {
	public readonly enabled = input(false);
	public readonly claims = input<ReviewClaims>();
	private readonly queueTitle = viewChild<ElementRef<HTMLElement>>('queueTitle');

	protected readonly cases = new ReviewQueue(this.enabled, this.claims, () => this.queueTitle()?.nativeElement.focus());

	protected readonly steps = [
		{ title: 'Pick a case', text: 'Start with a new case or search for a shopper.' },
		{ title: 'Compare registrations', text: 'Check the children’s names and birth dates on both registrations.' },
		{ title: 'Record the outcome', text: 'Leave a staff note and update the review status. If you’re unsure, put the case on hold.' },
	];
	protected readonly language = inject(AdminLanguageService);
	public readonly labels = labels;
	public readonly actionLabels = reviewActionLabels;
	public readonly statusHelp: Record<ReviewQueueStatus, string> = {
		new: 'Put this case back in the queue for an initial review.',
		'pending-shopper-response':
			'Use after reaching out when you still need a reply.',
		hold: 'Leave this case open while you get more information.',
		resolved:
			'Use when no further review is needed. Find the case under Resolved afterward.',
	};
	public readonly scopes = [
		{ id: 'open', label: 'Open' },
		{ id: 'resolved', label: 'Resolved' },
		{ id: 'all', label: 'All' },
	] as const;
}
