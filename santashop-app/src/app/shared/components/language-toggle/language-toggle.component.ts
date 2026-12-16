import { CustomerLanguageService } from '../../../core/services/customer-language.service';
import {
	ChangeDetectionStrategy,
	Component,
	inject,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';

import { IonText, IonToggle } from '@ionic/angular/standalone';

@Component({
	selector: 'app-language-toggle',
	templateUrl: './language-toggle.component.html',
	styleUrls: ['./language-toggle.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [IonToggle, IonText, TranslatePipe],
})
export class LanguageToggleComponent {
	private readonly language = inject(CustomerLanguageService);

	public readonly currentLanguage = toSignal(this.language.language$, {
		initialValue: 'en' as const,
	});

	public toggleLanguage(english: boolean): void {
		const next = english ? 'en' : 'es';
		if (next !== this.currentLanguage()) void this.language.setLanguage(next);
	}
}
