import { Directive, inject, OnInit, signal } from '@angular/core';
import { FormGroup, NonNullableFormBuilder } from '@angular/forms';
import { AppSettingsService } from '../../../../shared/services/app-settings.service';

@Directive()
export abstract class SettingsEditor implements OnInit {
	protected readonly service = inject(AppSettingsService);
	protected readonly builder = inject(NonNullableFormBuilder);
	public abstract readonly form: FormGroup;
	public readonly busy = signal(false);
	public readonly loaded = signal(false);
	public readonly error = signal('');
	public readonly saved = signal(false);
	public readonly version = signal('');
	private etag = '';

	protected abstract request(expectedEtag?: string): Promise<{ etag: string; version: string }>;
	protected abstract failure(error: unknown, publishing: boolean): string;

	public ngOnInit(): void {
		void this.reload();
	}

	protected readonly lockOnReload: boolean = true;

	public reload(): Promise<void> {
		return this.update(false);
	}

	public async publish(): Promise<void> {
		if (this.loaded() && this.form.dirty && this.form.valid) await this.update(true);
	}

	private async update(publishing: boolean): Promise<void> {
		if (this.busy()) return;
		this.busy.set(true);
		this.error.set('');
		this.saved.set(false);
		const lock = publishing || this.lockOnReload;
		if (lock) this.form.disable();
		try {
			const response = await this.request(publishing ? this.etag : undefined);
			this.etag = response.etag;
			this.version.set(response.version);
			this.loaded.set(true);
			this.saved.set(publishing);
		} catch (error) {
			this.error.set(this.failure(error, publishing));
		} finally {
			this.busy.set(false);
			if (lock) this.form.enable();
		}
	}
}
