import { Directive, inject } from '@angular/core';
import { IonContent } from '@ionic/angular/standalone';

/** Page through a named region inside Ionic's shadow scroll container. */
@Directive({
	selector: '[coreScrollRegion]',
	host: { role: 'region', tabindex: '0', '(keydown)': 'onKey($event)' },
})
export class ScrollRegionDirective {
	private readonly content = inject(IonContent);

	protected onKey(event: KeyboardEvent): void {
		if (event.target !== event.currentTarget || event.defaultPrevented || event.isComposing ||
			event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.key !== 'PageDown' && event.key !== 'PageUp') return;
		event.preventDefault();
		const direction = event.key === 'PageDown' ? 1 : -1;
		void this.content.getScrollElement().then((element) => {
			// Leave some text in view to keep the reader's place between pages.
			element.scrollBy({ top: direction * Math.max(1, Math.floor(element.clientHeight * 0.9)) });
		});
	}
}
