import { Routes } from '@angular/router';
import { provideStaffControls } from '@santashop/core/ui/staff';
import { provideRegistrationReview } from './pages/admin/stats/registration-review/registration-review-callables';
import { ADMIN_FIRESTORE_ROUTE_PROVIDERS } from './admin-firestore.providers';
import { adminRoutes } from './admin.routes';
import { AdminSessionComponent } from './admin-session.component';

export const adminFirestoreRoutes: Routes = [
	{
		path: '',
		providers: [...ADMIN_FIRESTORE_ROUTE_PROVIDERS, provideStaffControls(), provideRegistrationReview()],
		component: AdminSessionComponent,
		children: adminRoutes,
	},
];
