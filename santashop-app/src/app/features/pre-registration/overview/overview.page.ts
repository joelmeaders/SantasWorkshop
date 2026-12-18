import { type ChildSaveRequest } from '@santashop/core';
import { RegistrationWorkspace } from './registration-workspace';
import {
	afterNextRender, untracked, afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, inject, viewChild,
} from '@angular/core';
import { type Auth, Child } from '@santashop/models';
import { TranslateModule } from '@ngx-translate/core';
import { ChildrenCardComponent } from './children-card/children-card.component';
import { ScheduleCardComponent } from './schedule-card/schedule-card.component';
import { WaitingListComponent } from '../../waiting-list/waiting-list.component';
import { SubmitCardComponent } from './submit-card/submit-card.component';

@Component({
	providers: [RegistrationWorkspace],
	host: {
		'(window:hashchange)': 'focusHashSection()',
		'(document:visibilitychange)': 'resumeReview()',
		'(window:online)': 'resumeReview()',
	},
	selector: 'app-overview',
	templateUrl: './overview.page.html',
	styleUrls: ['./overview.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		WaitingListComponent, ChildrenCardComponent, ScheduleCardComponent, SubmitCardComponent,
		TranslateModule,
	],
})
export class OverviewPage {
	protected readonly workspace = inject(RegistrationWorkspace);
	private readonly reviewSection = viewChild<ElementRef<HTMLElement>>('reviewSection');
	private readonly childrenCard = viewChild(ChildrenCardComponent);
	private readonly submitCard = viewChild(SubmitCardComponent);

	protected focusHashSection(): void {
		const hash = window.location.hash.replace('#', '');
		if (!['children', 'appointment', 'review'].includes(hash)) return;
		window.setTimeout(() => document.getElementById(hash)?.focus());
	}

	constructor() {
		afterNextRender(() => this.focusHashSection());
		afterRenderEffect(() => {
			if (!this.workspace.reviewing()) return;
			const section = this.reviewSection()?.nativeElement;
			if (!section) return;
			untracked(() => this.childrenCard()?.collapseEditor());
			section.focus({ preventScroll: true });
			section.scrollIntoView({
				behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
				block: 'start',
			});
		});
	}

	protected resumeReview(): void {
		if (document.visibilityState !== 'hidden') this.workspace.resumeReview();
	}

	protected async saveChild(request: ChildSaveRequest): Promise<void> {
		const next = await this.workspace.saveChild(request);
		if (next === 'another') this.childrenCard()?.openNewChild();
		if (next === 'close') this.childrenCard()?.collapseEditor();
	}

	protected async deleteChild(child: Child): Promise<void> {
		if (await this.workspace.deleteChild(child)) this.childrenCard()?.collapseEditor();
	}

	protected async updateEmailAddress(request: Auth): Promise<void> {
		if (await this.workspace.updateEmailAddress(request)) this.submitCard()?.email.close();
	}
}
