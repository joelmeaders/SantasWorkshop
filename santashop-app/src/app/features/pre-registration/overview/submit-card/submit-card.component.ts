import { ReviewEmail } from './review-email';
import {
	model, afterNextRender, ChangeDetectionStrategy, Component, effect, ElementRef, inject, Injector, input, output, viewChild,
} from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import type { Auth, Child, DateTimeSlot } from '@santashop/models';
import { TimeSlotPipe } from '@santashop/core/customer';
import { TranslateModule } from '@ngx-translate/core';
import { CredentialFieldsComponent } from '../../../../shared/credential-fields.component';
import { LocalizedDatePipe } from '../../../../shared/pipes/localized-date.pipe';
import { RegistrationChildrenComponent } from '../../registration-children.component';

@Component({
	selector: 'app-submit-card',
	templateUrl: './submit-card.component.html',
	styleUrls: ['./submit-card.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule, CredentialFieldsComponent, RegistrationChildrenComponent, LocalizedDatePipe,
		TimeSlotPipe, TranslateModule,
	],
})
export class SubmitCardComponent {
	private readonly injector = inject(Injector);
	private readonly reviewButton = viewChild<ElementRef<HTMLButtonElement>>('reviewButton');
	public readonly children = input<Child[]>([]);
	public readonly dateTimeSlot = input<DateTimeSlot | null | undefined>();
	public readonly emailAddress = input('');
	public readonly canSubmit = input(false);
	public readonly busy = input(false);
	public readonly submitRequested = output<void>();
	public readonly emailUpdateRequested = output<Auth>();
	public readonly reviewRequested = output<void>();
	public readonly changesRequested = output<void>();
	public readonly expanded = model(false);
	public readonly email = new ReviewEmail(this.busy);

	constructor() {
		effect(() => {
			if (this.canSubmit() && globalThis.location?.hash === '#review') this.expanded.set(true);
		});
	}

	public makeChanges(): void {
		this.expanded.set(false);
		this.changesRequested.emit();
		afterNextRender(() => this.reviewButton()?.nativeElement.focus(), { injector: this.injector });
	}

	protected updateEmail(): void {
		const request = this.email.request();
		if (request) this.emailUpdateRequested.emit(request);
	}
}
