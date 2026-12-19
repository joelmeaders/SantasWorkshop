import { WaitingList } from './waiting-list';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { type DateTimeSlot, type Registration, type WaitingListSource } from '@santashop/models';
import { TranslateModule } from '@ngx-translate/core';

@Component({
	selector: 'app-waiting-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [TranslateModule],
	templateUrl: './waiting-list.component.html',
	styleUrls: ['./waiting-list.component.scss'],
})
export class WaitingListComponent {
	public readonly source = input<WaitingListSource>('overview');
	public readonly registration = input<Registration | undefined>();
	public readonly slots = input<DateTimeSlot[] | undefined>();
	public readonly dataError = input(false);
	public readonly retry = output<void>();
	public readonly membershipSettled = output<void>();
	protected readonly list = new WaitingList(this, () => this.retry.emit(), () => this.membershipSettled.emit());
}
