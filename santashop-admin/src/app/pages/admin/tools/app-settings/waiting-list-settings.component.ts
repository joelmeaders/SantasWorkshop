import { inject, ChangeDetectionStrategy, Component } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { WaitingListControls } from './settings-editor';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';

@Component({
	providers: [WaitingListControls],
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
		@if (settings.busy()) {
			<span class="shop-spinner" [attr.aria-label]="'Loading' | adminText" role="status"></span>
		}
		@if (settings.error()) {
			<p role="alert">{{ settings.error() | adminText }}</p>
		}
		@if (settings.saved()) {
			<p role="status">{{ 'Waiting list settings published.' | adminText }}</p>
		}
		@if (settings.loaded()) {
			<form [formGroup]="settings.form" (ngSubmit)="settings.publish()">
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
				<button class="shop-button" type="submit" [disabled]="!settings.canPublish()">{{
					'Publish waiting list settings' | adminText
				}}</button>
			</form>
		}
		<button class="shop-button" type="button" data-fill="outline" [disabled]="settings.busy()" (click)="settings.reload()">{{
			'Reload waiting list settings' | adminText
		}}</button>
	</section>`,
})
export class WaitingListSettingsComponent {
	protected readonly settings = inject(WaitingListControls);

	constructor() {
		void this.settings.reload();
	}
}
