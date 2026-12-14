import { AdminLanguageService } from './shared/preferences/admin-language.service';
import {
	Component,
	ChangeDetectionStrategy,
	computed,
	inject,
} from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import {
	AppUpdatePromptComponent,
	DEFAULT_APP_UPDATE_PROMPT_COPY,
} from '@santashop/core/admin';

@Component({
	selector: 'admin-root',
	templateUrl: 'app.component.html',
	styleUrls: ['app.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [IonApp, IonRouterOutlet, AppUpdatePromptComponent],
})
export class AppComponent {
	private readonly language = inject(AdminLanguageService);
	public readonly updateCopy = computed(() => {
		const copy = { ...DEFAULT_APP_UPDATE_PROMPT_COPY };
		for (const key of Object.keys(copy) as (keyof typeof copy)[]) {
			copy[key] = this.language.text(copy[key]);
		}
		return copy;
	});
}
