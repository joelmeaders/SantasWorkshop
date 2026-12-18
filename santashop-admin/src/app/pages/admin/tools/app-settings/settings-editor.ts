import {
	createDefaultPublicParameters, defaultWaitingListSettings, parsePublicParameters,
	type PublicParametersSettingsResponse, type WaitingListSettingsResponse,
} from '@santashop/models';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { computed, Injectable, inject, signal } from '@angular/core';
import { FormGroup, NonNullableFormBuilder } from '@angular/forms';
import { AppSettingsService } from '../../../../shared/services/app-settings.service';

abstract class SettingsEditor {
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

	protected readonly lockOnReload: boolean = true;

	public reload(): Promise<void> {
		return this.update(false);
	}

	public canPublish(): boolean {
		return this.loaded() && !this.busy() && this.form.dirty && this.form.valid;
	}

	public async publish(): Promise<void> {
		if (this.canPublish()) await this.update(true);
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

@Injectable()
export class PublicSettings extends SettingsEditor {
	private readonly language = inject(AdminLanguageService);
	private readonly defaults = createDefaultPublicParameters();
	public readonly form = this.builder.group({
		...this.defaults,
		admin: this.builder.group(this.defaults.admin),
		globalAlert: this.builder.group(this.defaults.globalAlert),
	});
	public readonly status = computed(() =>
		this.saved() ? this.language.text('Published version {{v0}}.', { v0: this.version() }) : '',
	);

	protected async request(expectedEtag?: string): Promise<PublicParametersSettingsResponse> {
		const response = expectedEtag === undefined
			? await this.service.read()
			: await this.service.publish({ settings: parsePublicParameters(this.form.getRawValue()), expectedEtag });
		this.form.reset(parsePublicParameters(response.settings));
		return response;
	}

	protected failure(error: unknown): string {
		const code = (error as { code?: string } | null)?.code;
		if (code === 'functions/aborted' || code === 'aborted') {
			return 'Settings changed since you loaded them. Your edits remain here. Copy your edits before selecting Discard edits and reload.';
		}
		return error instanceof Error ? error.message : 'Settings could not be saved or loaded. Your edits remain here.';
	}
}

@Injectable()
export class WaitingListControls extends SettingsEditor {
	protected override readonly lockOnReload = false;
	public readonly form = this.builder.group(defaultWaitingListSettings());

	protected async request(expectedEtag?: string): Promise<WaitingListSettingsResponse> {
		const response = expectedEtag === undefined
			? await this.service.readWaitingList()
			: await this.service.publishWaitingList({ settings: this.form.getRawValue(), expectedEtag });
		this.form.reset(response.settings);
		return response;
	}

	protected failure(_error: unknown, publishing: boolean): string {
		return publishing
			? 'Publication was not confirmed. Your edits remain here. Reload before retrying.'
			: 'Waiting list settings could not be loaded. Try again.';
	}
}
