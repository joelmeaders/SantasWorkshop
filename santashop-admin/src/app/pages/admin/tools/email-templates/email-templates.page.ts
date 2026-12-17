import { TemplateLibrary } from './template-library';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { HeaderComponent } from '../../../../shared/components/header/header.component';

@Component({
	providers: [TemplateLibrary],
	selector: 'admin-email-templates',
	templateUrl: './email-templates.page.html',
	styleUrls: ['./email-templates.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		HeaderComponent,
	],
})
export class EmailTemplatesPage {
	protected readonly library = inject(TemplateLibrary);

	constructor() {
		void this.library.load();
	}
}
