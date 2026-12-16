import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import {
	IonCardHeader, IonCardSubtitle, IonCardTitle, IonIcon, IonItem, IonLabel, IonList, IonNote, IonText,
} from '@ionic/angular/standalone';
import { TranslateModule } from '@ngx-translate/core';
import { dateToCalendarString } from '@santashop/core';
import { type Child, ToyType } from '@santashop/models';
import { addIcons } from 'ionicons';
import { alertCircle, happyOutline, manOutline, womanOutline } from 'ionicons/icons';
import { LocalizedDatePipe } from '../../shared/pipes/localized-date.pipe';

@Component({
	selector: 'app-registration-children',
	changeDetection: ChangeDetectionStrategy.OnPush,
	templateUrl: './registration-children.component.html',
	styleUrl: './registration-children.component.scss',
	imports: [
		IonCardHeader, IonCardSubtitle, IonCardTitle, IonIcon, IonItem, IonLabel, IonList,
		IonNote, IonText, TranslateModule, LocalizedDatePipe,
	],
})
export class RegistrationChildrenComponent {
	public readonly children = input.required<Child[]>();
	public readonly mode = input.required<'edit' | 'review' | 'ticket'>();
	public readonly busy = input(false);
	public readonly edit = output<Child>();
	protected readonly calendarDate = dateToCalendarString;
	protected readonly icons = {
		[ToyType.boy]: 'man-outline',
		[ToyType.girl]: 'woman-outline',
		[ToyType.infant]: 'happy-outline',
	};

	constructor() {
		addIcons({ alertCircle, happyOutline, manOutline, womanOutline });
	}
}
