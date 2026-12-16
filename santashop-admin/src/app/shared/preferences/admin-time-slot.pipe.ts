import { EVENT_TIME_ZONE } from '@santashop/models';
import { Pipe, PipeTransform, computed, inject } from '@angular/core';
import { AdminLanguageService } from './admin-language.service';
@Pipe({ name: 'adminTimeSlot', standalone: true, pure: false })
export class AdminTimeSlotPipe implements PipeTransform {
	private readonly language = inject(AdminLanguageService);
	private readonly time = computed(() => new Intl.DateTimeFormat(this.language.locale(), {
			timeZone: EVENT_TIME_ZONE,
			hour: 'numeric',
			minute: '2-digit',
		}));

	public transform(value: Date | string | number | null | undefined): string {
		if (value == null || value === '') return '';
		const start = new Date(value);
		const end = new Date(start.getTime() + 60 * 60 * 1000);
		return this.time().format(start) + ' – ' + this.time().format(end);
	}
}
