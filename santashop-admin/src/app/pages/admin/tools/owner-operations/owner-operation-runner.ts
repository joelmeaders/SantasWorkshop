import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, Validators } from '@angular/forms';
import { AuthService, PROGRAM_YEAR } from '@santashop/core/admin/firestore';
import {
	ownerOperationNeedsYear, type OwnerOperation, type OwnerOperationType, type PreviewOwnerOperationResponse,
} from '@santashop/models';
import { StatusPoller } from '../../../../shared/helpers/status-poller';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { OWNER_OPERATION_POLL_MS, OwnerOperationsService } from './owner-operations.service';

interface OperationOption {
	value: OwnerOperationType;
	label: string;
	description: string;
}

@Injectable()
export class OwnerOperationRunner {
	private readonly language = inject(AdminLanguageService);
	private readonly service = inject(OwnerOperationsService);
	private readonly authService = inject(AuthService);
	private readonly formBuilder = inject(NonNullableFormBuilder);
	private readonly programYear = inject(PROGRAM_YEAR);
	private selection = 0;
	public readonly operationId = signal<string | undefined>(undefined);
	public readonly options: readonly OperationOption[] = [
		{
			value: 'queue-reminder-emails', label: 'Queue reminder emails',
			description: 'Preview eligible registrations and queue event reminders.',
		},
		{
			value: 'export-marketing-emails', label: 'Export marketing emails',
			description: 'Create a private CSV of newsletter subscribers.',
		},
		{
			value: 'export-registered-emails', label: 'Export registered emails',
			description: 'Create a private CSV of submitted registrations for a year.',
		},
		{
			value: 'repair-checkin-flags', label: 'Repair check-in flags',
			description: 'Mark registrations that already have a matching check-in.',
		},
		{
			value: 'rebuild-checkin-stats', label: 'Rebuild check-in statistics',
			description: 'Recompute one year of check-in statistics without double counting.',
		},
		{
			value: 'yearly-reset', label: 'Run yearly reset',
			description: 'Require a marketing export, back up Firestore, then remove customer accounts, seasonal data, and old schedules.',
		},
	];

	public readonly form = this.formBuilder.group({
		operation: this.formBuilder.control<OwnerOperationType>('queue-reminder-emails', Validators.required),
		programYear: this.formBuilder.control(this.programYear, [Validators.required, Validators.min(2000)]),
		password: this.formBuilder.control('', Validators.required),
		confirmationPhrase: this.formBuilder.control('', Validators.required),
	});

	public readonly preview = signal<PreviewOwnerOperationResponse | undefined>(undefined);
	public readonly operation = signal<OwnerOperation | undefined>(undefined);
	public readonly busy = signal(false);
	private readonly statusMessageSource = signal<string | (() => string)>('');
	public readonly statusMessage = computed(() => {
		const value = this.statusMessageSource();
		return typeof value === 'function' ? value() : this.language.text(value);
	});
	public readonly errorMessage = signal('');
	private readonly poller = new StatusPoller<OwnerOperation>(
		OWNER_OPERATION_POLL_MS, (id) => this.service.get(id), (job) => this.updateStatus(job),
		(error) => {
			this.showError(error);
			this.busy.set(false);
		},
	);

	private readonly type = toSignal(this.form.controls.operation.valueChanges, {
		initialValue: this.form.controls.operation.value,
	});
	public readonly selectedOption = computed(() => this.options.find(option => option.value === this.type()) ?? this.options[0]);
	public readonly needsYear = computed(() => ownerOperationNeedsYear(this.selectedOption().value));

	constructor() {
		inject(DestroyRef).onDestroy(() => this.resetOperation());
		// Invalidate in the same turn as the edit, before a pending reauthentication can finish.
		this.form.controls.programYear.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
			if (!this.operationId()) this.resetOperation();
		});
	}

	private resetOperation(): void {
		this.selection++;
		this.poller.stop();
		this.operationId.set(undefined);
		this.operation.set(undefined);
		this.preview.set(undefined);
		this.errorMessage.set('');
		this.busy.set(false);
		this.statusMessageSource.set('');
		this.form.patchValue({ password: '', confirmationPhrase: '' });
	}

	public onOperationChange(): void {
		this.resetOperation();
		const reset = this.selectedOption().value === 'yearly-reset';
		this.form.controls.programYear.setValue(reset ? new Date().getFullYear() - 1 : this.programYear, { emitEvent: false });
	}

	public stageLabel(stage: string | undefined): string {
		if (!stage) return '';
		return stage.startsWith('purged-')
			? this.language.text('Removed {{collection}}', {
					collection: this.language.text(stage.slice(7)),
				})
			: this.language.text(stage);
	}

	public resultMessage({ result }: OwnerOperation): string {
		if (!result) return '';
		const counts = {
			rows: 'Created an export with {{count}} rows.',
			repaired: 'Repaired {{count}} registration check-in flags.',
			records: 'Rebuilt check-in statistics from {{count}} records.',
		};
		for (const [key, message] of Object.entries(counts)) {
			const count = result[key];
			if (typeof count === 'number') return this.language.text(message, { count });
		}
		if (typeof result['created'] === 'number') {
			return this.language.text('Created {{created}} schedules and skipped {{skipped}} existing schedules.',
				{ created: result['created'], skipped: result['skipped'] });
		}
		return this.language.text(result.message ?? '');
	}

	public async createPreview(): Promise<void> {
		this.resetOperation();
		const selection = this.selection;
		const { value } = this.selectedOption();
		this.busy.set(true);
		this.statusMessageSource.set('Calculating the operation preview…');
		try {
			const preview = await this.service.preview({
				operation: value, ...(this.needsYear() ? { programYear: this.form.controls.programYear.value } : {}),
			});
			if (selection !== this.selection) return;
			this.preview.set(preview);
			this.statusMessageSource.set('Preview ready. Reauthenticate and type the exact confirmation phrase.');
		} catch (error) {
			if (selection === this.selection) this.showError(error);
		} finally {
			if (selection === this.selection) this.busy.set(false);
		}
	}

	public async start(): Promise<void> {
		if (this.busy() || this.operationId()) return;
		const preview = this.preview();
		if (!preview || this.form.invalid) return this.form.markAllAsTouched();
		this.busy.set(true);
		this.errorMessage.set('');
		this.statusMessageSource.set('Reauthenticating and starting the operation…');
		const { password, confirmationPhrase } = this.form.controls;
		try {
			await this.authService.reauthenticate(password.value);
			if (preview !== this.preview()) return;
			const started = await this.service.start({ previewId: preview.previewId, confirmationPhrase: confirmationPhrase.value });
			if (preview !== this.preview()) return;
			password.setValue('');
			this.operationId.set(started.operationId);
			this.statusMessageSource.set('Operation queued.');
			await this.refreshStatus();
		} catch (error) {
			if (preview !== this.preview()) return;
			this.showError(error);
			this.busy.set(false);
		}
	}

	public async downloadExport(): Promise<void> {
		const operation = this.operation();
		if (!operation?.result?.['exportAvailable']) return;
		try {
			const result = await this.service.getExportUrl(operation.id);
			if (operation === this.operation()) window.open(result.url, '_blank', 'noopener,noreferrer');
		} catch (error) {
			if (operation === this.operation()) this.showError(error);
		}
	}

	public async refreshStatus(): Promise<void> {
		const id = this.operationId();
		if (!id) return;
		this.busy.set(true);
		this.errorMessage.set('');
		await this.poller.start(id);
	}

	private updateStatus(current: OwnerOperation): boolean {
		this.operation.set(current);
		this.statusMessageSource.set(() => this.language.text('{{v0}}: {{v1}}', {
			v0: this.language.text(current.operation), v1: this.stageLabel(current.stage ?? current.status),
		}));
		const failed = current.status === 'failed';
		if (failed) this.errorMessage.set(current.errorMessage ?? 'The operation failed.');
		const active = !failed && current.status !== 'succeeded';
		this.busy.set(active);
		return active;
	}

	private showError(error: unknown): void {
		const value = error as { details?: string; message?: string };
		this.errorMessage.set(
			value.details ?? value.message ?? 'An unexpected error occurred.',
		);
		this.statusMessageSource.set('');
	}
}
