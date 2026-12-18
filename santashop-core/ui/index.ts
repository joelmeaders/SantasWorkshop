import { provideEnvironmentInitializer, type EnvironmentProviders } from '@angular/core';
import { ShopAlert } from './alert';
import { ShopLoading, ShopModal } from './dialog';
import { ShopField } from './field';
import { ShopToast } from './toast';

export * from './angular-controls';
export * from './overlays';
export { ToastController } from './toast';
export type { ShopAlert } from './alert';
export type { ShopLoading, ShopModal } from './dialog';

const sharedControls = {
	'shop-alert': ShopAlert,
	'shop-loading': ShopLoading,
	'shop-modal': ShopModal,
	'shop-field': ShopField,
};

export function provideAdminUI(): EnvironmentProviders {
	return provideShopControls(sharedControls);
}

export function provideCustomerUI(): EnvironmentProviders {
	return provideShopControls({ ...sharedControls, 'shop-toast': ShopToast });
}

export function provideShopControls(controls: Record<string, CustomElementConstructor>): EnvironmentProviders {
	return provideEnvironmentInitializer(() => {
		for (const [name, element] of Object.entries(controls)) {
			if (!customElements.get(name)) customElements.define(name, element);
		}
	});
}
