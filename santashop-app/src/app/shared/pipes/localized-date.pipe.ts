import { Pipe, PipeTransform, inject } from '@angular/core';
import { DatePipe, registerLocaleData } from '@angular/common';
import localeEsUs from '@angular/common/locales/es-US';
import { CustomerLanguageService } from '../../core/services/customer-language.service';
import { getDateTimezoneOffset } from '@santashop/models';

registerLocaleData(localeEsUs);

@Pipe({
	name: 'localizedDate',
	standalone: true,
	pure: false,
})
export class LocalizedDatePipe implements PipeTransform {
	private readonly language = inject(CustomerLanguageService).language;
	private readonly englishDatePipe = new DatePipe('en-US');
	private readonly spanishDatePipe = new DatePipe('es-US');

	public transform(
		value: Date | string | number | null | undefined,
		format = 'mediumDate',
		timezone?: string,
	): string | null {
		const datePipe = this.language() === 'es' ? this.spanishDatePipe : this.englishDatePipe;

		const offset =
			value != null && value !== '' && timezone?.includes('/')
				? getDateTimezoneOffset(new Date(value), timezone)
				: timezone;
		return datePipe.transform(value, format, offset);
	}
}
