import { ModalController } from '@santashop/core/ui';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

@Component({
	selector: 'app-help',
	templateUrl: './help.page.html',
	styleUrls: ['./help.page.css'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		TranslateModule,
	],
})
export class HelpPage {
	private readonly modalController = inject(ModalController);

	private swipeStart?: Touch;

	protected beginSwipe(event: TouchEvent): void {
		const content = event.currentTarget as HTMLElement;
		this.swipeStart = content.scrollTop <= 0 && event.touches.length === 1 ? event.touches[0] : undefined;
	}

	protected finishSwipe(event: TouchEvent): void {
		const start = this.swipeStart;
		this.swipeStart = undefined;
		if (!start) return;
		const end = event.changedTouches[0];
		const distance = end.clientY - start.clientY;
		if (distance > 80 && distance > Math.abs(end.clientX - start.clientX)) void this.close();
	}

	public async close(): Promise<void> {
		await this.modalController.dismiss();
	}
}
