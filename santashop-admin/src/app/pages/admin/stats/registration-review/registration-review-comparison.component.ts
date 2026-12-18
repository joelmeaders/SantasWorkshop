import { includedChildCount, compareRegistrations } from './review-comparison';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { RegistrationReviewToolsComponent } from './registration-review-tools.component';
import { isRemoved, type ReviewCaseDetail, type ReviewClaims } from './registration-review-reader';

@Component({
	selector: 'admin-registration-review-comparison',
	templateUrl: './registration-review-comparison.component.html',
	styleUrl: './registration-review-comparison.component.scss',
	imports: [AdminTextPipe, RegistrationReviewToolsComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegistrationReviewComparisonComponent {
	public readonly review = input.required<ReviewCaseDetail>();
	public readonly claims = input<ReviewClaims>();
	public readonly updated = output<string>();
	protected readonly isRemoved = isRemoved;
	protected readonly includedChildCount = includedChildCount;
	protected readonly language = inject(AdminLanguageService);

	protected readonly comparisonRecords = computed(() => compareRegistrations(this.review()));
}
