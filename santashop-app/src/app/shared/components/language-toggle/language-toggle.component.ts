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
	protected readonly language = inject(CustomerLanguageService);
}
