import { CustomerLanguageService } from '../../../core/services/customer-language.service';
import {
	ChangeDetectionStrategy,
	Component,
	inject,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
	selector: 'app-language-toggle',
	templateUrl: './language-toggle.component.html',
	styleUrls: ['./language-toggle.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [TranslatePipe],
})
export class LanguageToggleComponent {
	private readonly language = inject(CustomerLanguageService);

	public readonly currentLanguage = this.language.language;

	public toggleLanguage(english: boolean): void {
		const next = english ? 'en' : 'es';
		if (next !== this.currentLanguage()) void this.language.setLanguage(next);
	}
}
