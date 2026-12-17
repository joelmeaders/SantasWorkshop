import { readPreference, savePreference } from '@santashop/core/admin';
import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';

export type AdminTheme = 'system' | 'light' | 'dark';

const preference = 'santashop-admin-theme';

function savedTheme(): AdminTheme {
	const saved = readPreference(preference);
	return saved === 'light' || saved === 'dark' ? saved : 'system';
}

@Injectable({ providedIn: 'root' })
export class AdminThemeService {
	private readonly media = matchMedia('(prefers-color-scheme: dark)');
	private readonly systemDark = signal(this.media.matches);
	public readonly theme = signal(savedTheme());
	public readonly dark = computed(() => this.theme() === 'system' ? this.systemDark() : this.theme() === 'dark');

	constructor() {
		const onChange = (): void => this.systemDark.set(this.media.matches);
		this.media.addEventListener('change', onChange);
		inject(DestroyRef).onDestroy(() => this.media.removeEventListener('change', onChange));
		effect(() => {
			const dark = this.dark();
			const background = dark ? '#292d30' : '#e9e9e6';
			const root = document.documentElement;
			const scheme = dark ? 'dark' : 'light';
			root.dataset['adminTheme'] = scheme;
			root.style.colorScheme = scheme;
			root.style.backgroundColor = background;
			document.body.classList.toggle('dark', dark);
			document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
		});
	}

	public setTheme(theme: AdminTheme): void {
		this.theme.set(theme);
		savePreference(preference, theme);
	}
}
