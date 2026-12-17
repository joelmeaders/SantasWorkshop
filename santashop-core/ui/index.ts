import { provideAppInitializer, type EnvironmentProviders } from '@angular/core';
import { ShopActions } from './actions';
import { ShopAlert } from './alert';
import { ShopLoading, ShopModal } from './dialog';
import { ShopField } from './field';
import { ShopOption, ShopSelect } from './select';
import { ShopToast } from './toast';

export * from './angular-controls';
export * from './overlays';
export * from './select-directives';
export { ToastController } from './toast';
export type { ShopAlert } from './alert';
export type { ShopLoading, ShopModal } from './dialog';

export function provideAdminUI(): EnvironmentProviders {
	return provideShopUI({
		'shop-actions': ShopActions,
		'shop-option': ShopOption,
		'shop-select': ShopSelect,
	});
}

export function provideCustomerUI(): EnvironmentProviders {
	return provideShopUI({ 'shop-toast': ShopToast });
}

function provideShopUI(controls: Record<string, CustomElementConstructor>): EnvironmentProviders {
	return provideAppInitializer(() => {
		for (const [name, element] of Object.entries({
			'shop-alert': ShopAlert,
			'shop-loading': ShopLoading,
			'shop-modal': ShopModal,
			'shop-field': ShopField,
			...controls,
		})) {
			if (!customElements.get(name)) customElements.define(name, element);
		}
	});
}
