import { RegistrationTicket } from './registration-ticket';
import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { AppointmentSlots, TimeSlotPipe } from '@santashop/core';
import { TranslateModule } from '@ngx-translate/core';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { RegistrationChildrenComponent } from '../registration-children.component';

@Component({
	selector: 'app-confirmation',
	templateUrl: './confirmation.page.html',
	styleUrls: ['./confirmation.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [RegistrationTicket, AppointmentSlots],
	imports: [
		RegistrationChildrenComponent, LocalizedDatePipe, TimeSlotPipe, TranslateModule,
	],
})
export class ConfirmationPage {
	protected readonly ticket = inject(RegistrationTicket);
	private readonly eventInformation =
		viewChild.required<ElementRef<HTMLElement>>('eventInformation');

	public showEventInformation(): void {
		const target = this.eventInformation().nativeElement;
		const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		target.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth' });
		target.focus({ preventScroll: true });
	}

	protected readonly maps = [
		{ name: 'EVENT_INFO.GOOGLE_MAPS', directions: 'https://www.google.com/maps/dir/?api=1&destination=' },
		{ name: 'EVENT_INFO.APPLE_MAPS', directions: 'https://maps.apple.com/?daddr=' },
	];
}
