import { ChildRoster } from './child-roster';
import {
	model, ChangeDetectionStrategy, Component, CUSTOM_ELEMENTS_SCHEMA, type ElementRef, input, viewChild,
} from '@angular/core';
import { dateToCalendarString } from '@santashop/core/admin/firestore';
import type { Child } from '@santashop/models';
import { AdminCalendarDatePipe } from '../../preferences/admin-calendar-date.pipe';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';

@Component({
	schemas: [CUSTOM_ELEMENTS_SCHEMA],
	selector: 'admin-manage-children',
	templateUrl: './manage-children.component.html',
	styleUrls: ['./manage-children.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, AdminCalendarDatePipe,
	],
})
export class ManageChildrenComponent {
	protected readonly calendarDate = dateToCalendarString;
	private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
	public readonly children = model<Child[]>([]);
	public readonly disabled = input(false);
	public readonly markRequiredFields = input(false);
	protected readonly roster = new ChildRoster(this.children, this.disabled, this.markRequiredFields);

	protected async removeChild(id: number): Promise<void> {
		if (await this.roster.remove(id)) this.addButton()?.nativeElement.focus();
	}
}
