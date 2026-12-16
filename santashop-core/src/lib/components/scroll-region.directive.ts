import { Directive } from '@angular/core';

/** Page through a named region inside the page scroll container. */
@Directive({
	selector: '[coreScrollRegion]',
	host: { role: 'region', tabindex: '0', '(keydown)': 'onKey($event)' },
})
export class ScrollRegionDirective {
	protected onKey(event: KeyboardEvent): void {
		if (event.target !== event.currentTarget || event.defaultPrevented || event.isComposing ||
			event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
		if (event.key !== 'PageDown' && event.key !== 'PageUp') return;
		event.preventDefault();
		const direction = event.key === 'PageDown' ? 1 : -1;
		const element = (event.currentTarget as HTMLElement).closest('.shop-content');
		if (element) element.scrollBy({ top: direction * element.clientHeight });
	}
}
