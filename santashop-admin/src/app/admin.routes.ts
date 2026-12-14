import type { CanActivateFn, Route, Routes } from '@angular/router';
import { adminOnlyGuard, ownerOnlyGuard, checkInStaffGuard } from './auth.guards';
import { registrationReviewGuard } from './pages/admin/stats/registration-review/registration-review-route.guard';

type PageLoader = NonNullable<Route['loadComponent']>;

function page(path: string, title: string, loadComponent: PageLoader, guard?: CanActivateFn): Route {
	return {
		path,
		loadComponent,
		...(title && { title: 'DSCS: ' + title }),
		...(guard && { canActivate: [guard] }),
	};
}

const checkIn: Routes = [
	{ path: '', redirectTo: 'scan', pathMatch: 'full' },
	page('scan', 'Scan Registration Codes', () =>
		import('./pages/admin/checkin/scan/scan.page').then(m => m.ScanPage)),
	page('review', 'Review Information', () =>
		import('./pages/admin/checkin/review/review.page').then(m => m.ReviewPage)),
	page('confirmation', 'Checked In', () =>
		import('./pages/admin/checkin/confirmation/confirmation.page').then(m => m.ConfirmationPage)),
	page('duplicate/:uid', 'Duplicate Check-In', () =>
		import('./pages/admin/checkin/duplicate/duplicate.page').then(m => m.DuplicatePage)),
];

const search: Routes = [
	{
		path: '', pathMatch: 'full',
		loadComponent: () => import('./pages/admin/search/search.page').then(m => m.SearchPage),
	},
	page('by-name', 'Search By Name', () =>
		import('./pages/admin/search/by-name/by-name.page').then(m => m.ByNamePage)),
	page('by-email', 'Search By Email', () =>
		import('./pages/admin/search/by-email/by-email.page').then(m => m.ByEmailPage)),
	page('by-code', 'Search By Code', () =>
		import('./pages/admin/search/by-code/by-code.page').then(m => m.ByCodePage)),
	page('results', 'Search Results', () =>
		import('./pages/admin/search/results/results.page').then(m => m.ResultsPage)),
];

const reports: Routes = [
	page('registration-review', 'Registration review', () =>
		import('./pages/admin/stats/registration-review/registration-review-route.page')
			.then(m => m.RegistrationReviewRoutePage), registrationReviewGuard),
	page('scan-risk', '', () =>
		import('./pages/admin/stats/scan-risk/scan-risk.page').then(m => m.ScanRiskPage)),
	page('scan-risk/:uid', '', () =>
		import('./pages/admin/stats/scan-risk/scan-risk-detail.page').then(m => m.ScanRiskDetailPage)),
	page('registration', '', () =>
		import('./pages/admin/stats/registration/registration.page').then(m => m.RegistrationPage)),
	page('check-in', '', () =>
		import('./pages/admin/stats/check-in/check-in.page').then(m => m.CheckInPage)),
	page('user', '', () =>
		import('./pages/admin/stats/user/user.page').then(m => m.UserPage)),
];

const adminPage = (path: string, title: string, load: PageLoader): Route =>
	page(path, title, load, adminOnlyGuard);
const ownerPage = (path: string, title: string, load: PageLoader): Route =>
	page(path, title, load, ownerOnlyGuard);
const editTemplate: PageLoader = () =>
	import('./pages/admin/tools/email-templates/email-template-editor.page').then(m => m.EmailTemplateEditorPage);

export const adminRoutes: Routes = [{
	path: '',
	title: 'DSCS Home',
	loadComponent: () => import('./pages/admin/admin.page').then(m => m.AdminPage),
	children: [
		page('landing', '', () => import('./pages/admin/landing/landing.page').then(m => m.LandingPage)),
		{ path: 'checkin', title: 'DSCS: Check In', children: checkIn },
		{ path: 'search', title: 'DSCS: Search', children: search },
		page('registration', 'Register', () =>
			import('./pages/admin/registration/registration.page').then(m => m.RegistrationPage), checkInStaffGuard),
		adminPage('pre-registration', 'Pre-Registration', () =>
			import('./pages/admin/pre-registration/pre-registration.page').then(m => m.PreRegistrationPage)),
		adminPage('resend-email', 'Resend Email', () =>
			import('./pages/admin/tools/resend-email/resend-email.page').then(m => m.ResendEmailPage)),
		adminPage('schedule-editor', 'Schedule Editor', () =>
			import('./pages/admin/tools/schedule-editor/schedule-editor.page').then(m => m.ScheduleEditorPage)),
		adminPage('email-templates', 'Email Templates', () =>
			import('./pages/admin/tools/email-templates/email-templates.page').then(m => m.EmailTemplatesPage)),
		adminPage('email-templates/create', 'Create Email Template', editTemplate),
		adminPage('email-templates/:key', 'Edit Email Template', editTemplate),
		ownerPage('app-settings', 'App settings', () =>
			import('./pages/admin/tools/app-settings/app-settings.page').then(m => m.AppSettingsPage)),
		ownerPage('owner-operations', 'Owner Operations', () =>
			import('./pages/admin/tools/owner-operations/owner-operations.page').then(m => m.OwnerOperationsPage)),
		ownerPage('waiting-list', 'Waiting list', () =>
			import('./pages/admin/tools/waiting-list/waiting-list.page').then(m => m.WaitingListPage)),
		adminPage('users', 'User Management', () =>
			import('./pages/admin/users/users.page').then(m => m.UsersPage)),
		{ path: '', redirectTo: 'landing', pathMatch: 'full' },
		{ path: 'stats', canActivate: [adminOnlyGuard], children: reports },
	],
}];
