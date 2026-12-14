import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { AppUpdatePromptComponent } from './app-update-prompt.component';
import { AppUpdateService } from '../services/app-update.service';

it('selects the supplied update instructions for each recovery state', () => {
	TestBed.configureTestingModule({
		providers: [
			AppUpdatePromptComponent,
			{ provide: AppUpdateService, useValue: {} },
		],
	});
	const prompt = TestBed.inject(AppUpdatePromptComponent);
	prompt.copy = {
		...prompt.copy,
		readyTitle: 'New version',
		readyMessage: 'Save changes before updating.',
		failedTitle: 'Update failed',
		failedMessage: 'Continue with the current version.',
		unrecoverableTitle: 'Refresh required',
		unrecoverableMessage: 'Reload to continue.',
	};
	for (const state of ['ready', 'failed', 'unrecoverable'] as const) {
		expect(prompt.titleFor(state)).toBe(prompt.copy[`${state}Title`]);
		expect(prompt.messageFor(state)).toBe(prompt.copy[`${state}Message`]);
	}
});
