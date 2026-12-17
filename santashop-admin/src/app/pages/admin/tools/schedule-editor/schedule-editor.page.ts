import { ScheduleEditor } from './schedule-editor';
import { FieldDirective } from '@santashop/core/ui';
import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminDatePipe } from '../../../../shared/preferences/admin-date.pipe';
import { AdminTimeSlotPipe } from '../../../../shared/preferences/admin-time-slot.pipe';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ScheduleStore } from './schedule-store';

@Component({
	selector: 'admin-schedule-editor',
	templateUrl: './schedule-editor.page.html',
	styleUrls: ['./schedule-editor.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [ScheduleEditor, ScheduleStore],
	imports: [
		AdminDatePipe, AdminTextPipe, HeaderComponent, ReactiveFormsModule, AdminTimeSlotPipe, NgTemplateOutlet,
		FieldDirective, SelectDirective, OptionDirective,
	],
})
export class ScheduleEditorPage {
	public readonly editor = inject(ScheduleEditor);
	protected readonly boundaries = [
		{ date: 'startDate', dateId: 'generateStartDate', dateLabel: 'Start date',
			hour: 'startHour', hourId: 'generateStartHour', hourLabel: 'Start hour' },
		{ date: 'endDate', dateId: 'generateEndDate', dateLabel: 'End date',
			hour: 'endHour', hourId: 'generateEndHour', hourLabel: 'End hour' },
	];
	public readonly hourOptions = Array.from({ length: 24 }, (_, hour) => hour);
}
