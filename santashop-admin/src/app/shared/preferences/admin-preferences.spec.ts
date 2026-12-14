import { AdminCalendarDatePipe } from './admin-calendar-date.pipe';
import { AdminTimeSlotPipe } from './admin-time-slot.pipe';
import { AdminNumberPipe } from './admin-number.pipe';
import { TestBed } from '@angular/core/testing';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, throwError } from 'rxjs';
import english from '../../../assets/i18n/en.json';
import spanish from '../../../assets/i18n/es.json';

import { AdminLanguageService } from './admin-language.service';
import {
	readAdminPreference,
	saveAdminPreference,
} from './admin-theme.service';
import { AdminTextPipe } from './admin-text.pipe';
import { AdminDatePipe } from './admin-date.pipe';

describe('Admin language and appearance', () => {
	afterEach(() => vi.restoreAllMocks());

	it('formats values and resolves labels using the current staff language', async () => {
		const language = TestBed.inject(AdminLanguageService);
		const text = TestBed.runInInjectionContext(() => new AdminTextPipe());
		expect(text.transform(null)).toBe('');
		expect(text.transform(1234)).toBe('1,234');
		expect(text.transform('First Name')).toBe('First Name');
		await firstValueFrom(TestBed.inject(TranslateService).use('es'));
		expect(text.transform('First Name')).toBe('Nombre');
		expect(text.transform(() => language.text('Search'))).toBe('Buscar');
		expect(language.text('First\n    Name')).toBe('Nombre');
		expect(
			language.text('Reserved {{ v0 }} of {{\n v1 }}', { v0: 2, v1: 10 }),
		).toBe('Reservados: 2 de 10');
		expect(language.text('An untranslated phrase')).toBe(
			'An untranslated phrase',
		);
	});

	it('preserves every translated label and its interpolation parameters', () => {
		const parameters = (value: string): string[] =>
			(value.match(/\{\{\w+\}\}/g) ?? []).sort();
		expect(Object.keys(spanish).sort()).toEqual(
			Object.keys(english).sort(),
		);
		for (const key of Object.keys(english) as (keyof typeof english)[]) {
			expect(spanish[key].trim(), key).not.toBe('');
			expect(parameters(spanish[key]), key).toEqual(
				parameters(english[key]),
			);
		}
	});
	it('keeps staff preferences independent and tolerates blocked storage', () => {
		const key = 'santashop-admin-language';
		saveAdminPreference(key, 'es');
		expect(readAdminPreference(key)).toBe('es');
		expect(readAdminPreference('santashop-language')).not.toBe('es');
		const blocked = (): never => {
			throw new DOMException('Blocked');
		};
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
		saveAdminPreference(key, 'en');
		expect(readAdminPreference(key)).toBe('es');
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
		expect(readAdminPreference(key)).toBeNull();
	});

	it('keeps the current language and reports a failed dictionary load', async () => {
		const language = TestBed.inject(AdminLanguageService);
		vi.spyOn(TestBed.inject(TranslateService), 'use').mockReturnValue(
			throwError(() => new Error('Dictionary unavailable')),
		);
		await language.setLanguage('es');
		expect(language.language()).toBe('en');
		expect(language.loadFailed()).toBe(true);
		expect(language.changing()).toBe(false);
		expect(language.text('Search')).toBe('Search');
	});

	it('keeps date-only labels, zeros and Denver hours distinct from missing report values', () => {
		const [date, time, number] = TestBed.runInInjectionContext(
			() =>
				[
					new AdminCalendarDatePipe(),
					new AdminTimeSlotPipe(),
					new AdminNumberPipe(),
				] as const,
		);
		expect(date.transform(null)).toBe('');
		expect(date.transform('2026-12-13')).toBe('Dec 13, 2026');
		expect(number.transform(undefined)).toBeNull();
		expect(number.transform(0)).toBe('0');
		expect(time.transform(null)).toBe('');
		expect(time.transform('')).toBe('');
		expect(time.transform('2026-03-08T08:00:00Z')).toBe(
			'1:00 AM – 3:00 AM',
		);
	});
	it('formats Spanish dates in Denver time', () => {
		TestBed.inject(AdminLanguageService).language.set('es');
		const pipe = TestBed.runInInjectionContext(() => new AdminDatePipe());
		expect(pipe.transform('2026-12-13T01:00:00Z', 'longDate')).toContain(
			'12 de diciembre',
		);
	});
});
