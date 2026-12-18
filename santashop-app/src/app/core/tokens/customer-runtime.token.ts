import { InjectionToken } from '@angular/core';
import type { ShopConfig } from '@santashop/core/customer';

export type CustomerAppConfig = ShopConfig;
export const CUSTOMER_APP_CONFIG = new InjectionToken<CustomerAppConfig>('customer-app-config');
