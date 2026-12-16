import { Injectable, computed, inject, signal } from '@angular/core';
import { EVENT_TIME_ZONE, parseCalendarDate } from '@santashop/models';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { readPreference, savePreference } from '@santashop/core/admin';

export type AdminLanguage = 'en' | 'es';

export function eventDateTime(locale: string): Intl.DateTimeFormat {
	return new Intl.DateTimeFormat(locale, { timeZone: EVENT_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' });
}

@Injectable({ providedIn: 'root' })
export class AdminLanguageService {
	private readonly translate = inject(TranslateService);
	public readonly language = signal<AdminLanguage>('en');
	public readonly locale = computed(() => this.language() === 'es' ? 'es-US' : 'en-US');
	public readonly numberFormat = computed(() => new Intl.NumberFormat(this.locale()));
	public readonly eventDateTime = computed(() => eventDateTime(this.locale()));
	private readonly calendar = computed(() => new Intl.DateTimeFormat(this.locale(), {
		dateStyle: 'medium', timeZone: 'UTC',
	}));
	public readonly changing = signal(false);
	public readonly loadFailed = signal(false);
	private sequence = 0;
	private sources = new Map<string, string>();

	public async initialize(): Promise<void> {
		await this.setLanguage(
			readPreference('santashop-admin-language') === 'es'
				? 'es'
				: 'en',
		);
	}

	public async setLanguage(language: AdminLanguage): Promise<void> {
		const sequence = ++this.sequence;
		this.changing.set(true);
		this.loadFailed.set(false);
		try {
			const dictionary = await firstValueFrom(
				this.translate.use(language),
			);
			if (sequence !== this.sequence) return;
			this.sources = new Map(
				Object.entries(dictionary)
					.filter(
						(entry): entry is [string, string] =>
							typeof entry[1] === 'string',
					)
					.map(([key, value]) => [value, key]),
			);
			this.language.set(language);
			document.documentElement.lang = language;
			savePreference('santashop-admin-language', language);
		} catch {
			if (sequence === this.sequence) this.loadFailed.set(true);
		} finally {
			if (sequence === this.sequence) this.changing.set(false);
		}
	}

	/** English source phrases are dictionary keys and readable fallbacks. */
	public text(source: string, params?: Record<string, unknown>): string {
		this.language();
		if (!source) return source;
		// Template formatting may wrap a source phrase onto several lines.
		const key = source.replace(/\s+/g, ' ').trim()
			.replace(/\{\{\s*(\w+)\s*\}\}/g, '{{$1}}');
		if (!key) return source;
		const translated = this.translate.instant(key, params) as string;
		if (translated !== key) return translated;
		return params
			? source.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string): string =>
					String(params[name] ?? ''),
				)
			: source;
	}

	public source(value: string): string {
		return this.sources.get(value) ?? value;
	}

	public eventTime(value?: string, kind: 'timestamp' | 'appointment' = 'timestamp'): string {
		// Older appointments contain the original display label instead of a timestamp.
		if (kind === 'appointment' && value && !/^\d{4}-\d{2}-\d{2}T/u.test(value)) return value;
		const time = Date.parse(value ?? '');
		return Number.isFinite(time) ? this.eventDateTime().format(time) + ' MT' : this.text('Not available');
	}

	public calendarDate(key: string): string {
		const date = parseCalendarDate(key);
		return date ? this.calendar().format(date) : this.text('Unavailable');
	}
}
