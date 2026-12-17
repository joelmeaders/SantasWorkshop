import { ModalController } from '@santashop/core/ui';
import { RouterOutlet } from '@angular/router';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { AppUpdatePromptComponent } from '@santashop/core/customer';
import { ApplicationService } from './core/services/application.service';

@Component({
	selector: 'app-root',
	templateUrl: 'app.component.html',
	styleUrls: ['app.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [RouterOutlet, TranslateModule, AppUpdatePromptComponent],
	providers: [ModalController],
})
export class AppComponent {
	constructor() {
		void inject(ApplicationService).initialize();
	}
}
