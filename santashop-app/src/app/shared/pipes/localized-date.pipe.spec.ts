import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizedDatePipe } from './localized-date.pipe';

describe('LocalizedDatePipe', () => {
	const onLangChange = new Subject<void>();
	let language: 'en' | 'es';
	let pipe: LocalizedDatePipe;

	beforeEach(() => {
		language = 'en';
		TestBed.configureTestingModule({
			providers: [
				LocalizedDatePipe,
				{
					provide: TranslateService,
					useValue: {
						getCurrentLang: (): string => language,
						onLangChange,
					},
				},
				{
					provide: ChangeDetectorRef,
					useValue: { markForCheck: vi.fn() },
				},
			],
		});
		pipe = TestBed.inject(LocalizedDatePipe);
	});

	it.each([
		[
			'2026-12-20T12:00:00Z',
			'UTC',
			'Sunday, December 20, 2026',
			'domingo, 20 de diciembre de 2026',
		],
		[
			'2026-07-13T00:30:00Z',
			'America/Denver',
			'Sunday, July 12, 2026',
			'domingo, 12 de julio de 2026',
		],
	])(
		'uses the active language and %s in %s',
		(instant, zone, english, spanish) => {
			const date = new Date(instant);
			expect(pipe.transform(date, 'fullDate', zone)).toBe(english);
			language = 'es';
			onLangChange.next();
			expect(pipe.transform(date, 'fullDate', zone)).toBe(spanish);
		},
	);

	it('uses daylight saving time for appointments and leaves date-only birthdays unchanged', () => {
		expect(
			pipe.transform('2026-07-12T16:00:00Z', 'h:mm a', 'America/Denver'),
		).toBe('10:00 AM');
		expect(pipe.transform('2015-01-01', 'yyyy-MM-dd')).toBe('2015-01-01');
		expect(pipe.transform(null)).toBeNull();
	});
});
