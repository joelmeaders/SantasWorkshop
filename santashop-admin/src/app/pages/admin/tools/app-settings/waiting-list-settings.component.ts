import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { SettingsEditor } from './settings-editor';
import {
	defaultWaitingListSettings,
	type WaitingListSettingsResponse,
} from '@santashop/models';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-waiting-list-settings',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ReactiveFormsModule,
		AdminTextPipe,
	],
	template: `<section
		aria-labelledby="waiting-settings-heading"
		class="shop-padding"
	>
		<h2 id="waiting-settings-heading">
			{{ 'Waiting list controls' | adminText }}
		</h2>
		<p>
			{{ 'Joining and email delivery have separate controls.' | adminText }}
		</p>
		@if (busy()) {
			<span class="shop-spinner" [attr.aria-label]="'Loading' | adminText" role="status"></span>
		}
		@if (error()) {
			<p role="alert">{{ error() | adminText }}</p>
		}
		@if (saved()) {
			<p role="status">{{ 'Waiting list settings published.' | adminText }}</p>
		}
		@if (loaded()) {
			<form [formGroup]="form" (ngSubmit)="publish()">
				<div class="shop-item">
					<label class="shop-choice">
						<input type="checkbox" role="switch" class="shop-toggle" formControlName="joiningEnabled" />
						{{ 'Allow customers to join the waiting list' | adminText }}
					</label>
				</div>
				<div class="shop-item">
					<label class="shop-choice">
						<input type="checkbox" role="switch" class="shop-toggle" formControlName="emailSendingEnabled" />
						{{ 'Allow waiting-list capacity emails' | adminText }}
					</label>
				</div>
				<p>{{ 'Existing members can always leave the list.' | adminText }}</p>
				<button class="shop-button" type="submit" [disabled]="busy() || !form.dirty">{{
					'Publish waiting list settings' | adminText
				}}</button>
			</form>
		}
		<button class="shop-button" type="button" data-fill="outline" [disabled]="busy()" (click)="reload()">{{
			'Reload waiting list settings' | adminText
		}}</button>
	</section>`,
})
export class WaitingListSettingsComponent extends SettingsEditor {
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
