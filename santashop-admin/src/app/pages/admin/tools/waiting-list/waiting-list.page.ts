import { WaitingListDispatch } from './waiting-list-dispatch';
import { ChangeDetectionStrategy, Component, ElementRef, viewChild } from '@angular/core';
import { ScrollRegionDirective } from '@santashop/core/admin';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { WaitingListEmailPreviewComponent } from './waiting-list-email-preview.component';

@Component({
	selector: 'admin-waiting-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ScrollRegionDirective, WaitingListEmailPreviewComponent, AdminTextPipe, HeaderComponent],
	templateUrl: './waiting-list.page.html',
	styleUrls: ['./waiting-list.page.scss'],
})
export class WaitingListPage {
	private readonly content = viewChild<ElementRef<HTMLElement>>('content');
	protected readonly dispatch = new WaitingListDispatch(() => {
		this.content()?.nativeElement.scrollTo({ top: 0, behavior: 'smooth' });
	});

	constructor() {
		void this.dispatch.reload();
	}
}
