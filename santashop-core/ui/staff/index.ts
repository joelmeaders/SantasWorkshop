import type { EnvironmentProviders } from '@angular/core';
import { provideShopControls } from '@santashop/core/ui';
import { ShopActions } from './actions';
import { ShopOption, ShopSelect } from './select';

export * from './select-directives';

export function provideStaffControls(): EnvironmentProviders {
	return provideShopControls({
		'shop-actions': ShopActions,
		'shop-option': ShopOption,
		'shop-select': ShopSelect,
	});
}
