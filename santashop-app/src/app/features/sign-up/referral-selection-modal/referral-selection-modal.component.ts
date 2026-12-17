import { ReferralSelection } from './referral-selection';
import { FieldDirective } from '@santashop/core/ui';
import {
	effect, input, afterRenderEffect, ElementRef, viewChild, ChangeDetectionStrategy, Component, inject,
} from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

@Component({
	providers: [ReferralSelection],
	selector: 'app-referral-selection-modal',
	templateUrl: './referral-selection-modal.component.html',
	styleUrls: ['./referral-selection-modal.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, TranslateModule, FieldDirective,
	],
})
export class ReferralSelectionModalComponent {
	public readonly currentValue = input<string>();
	protected readonly selection = inject(ReferralSelection);
	protected readonly sections = [
		{ key: 'common', label: 'REFERRAL.COMMON_OPTIONS' },
		{ key: 'alphabetical', label: 'REFERRAL.ALPHABETICAL' },
	] as const;

	private readonly otherInput = viewChild<ElementRef<HTMLInputElement>>('otherInput');

	constructor() {
		effect(() => this.selection.load(this.currentValue()));
		afterRenderEffect(() => this.otherInput()?.nativeElement.focus());
	}
}
