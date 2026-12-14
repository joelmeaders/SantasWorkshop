import { computed, inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AppStateService, AuthService } from '@santashop/core/admin/firestore';
import { map, of } from 'rxjs';
import {
	REGISTRATION_REVIEW_READER, canReadRegistrationReview,
} from '../../../pages/admin/stats/registration-review/registration-review-reader';

interface Destination {
	path: string;
	label: string;
	icon: string;
	id?: string;
	enabled?: Signal<boolean>;
	ariaCurrent?: 'page';
}

const tools: Destination[] = [
	{ path: 'resend-email', label: 'Resend Registration Emails', icon: 'mail' },
	{ path: 'schedule-editor', label: 'Schedule & Capacity Editor', icon: 'calendar', id: 'scheduleEditorNav' },
	{ path: 'email-templates', label: 'Email Templates', icon: 'document-text' },
	{ path: 'users', label: 'User Management', icon: 'people' },
];
const ownerTools: Destination[] = [
	{ path: 'app-settings', label: 'App settings', icon: 'settings', id: 'appSettingsNav' },
	{ path: 'owner-operations', label: 'Owner Operations', icon: 'shield-checkmark', id: 'ownerOperationsNav' },
];
const waitingList = { path: 'waiting-list', label: 'Waiting list', icon: 'mail', id: 'waitingListNav' };
const review: Destination = {
	ariaCurrent: 'page',
	path: 'stats/registration-review', label: 'Registration review', icon: 'document-text', id: 'registrationReviewNav',
};
const scanRisk = { path: 'stats/scan-risk', label: 'Scan Risk Review', icon: 'alert-circle', id: 'scanRiskReviewNav' };
const reports: Destination[] = [
	{ path: 'stats/registration', label: 'Registration Stats', icon: 'stats-chart' },
	{ path: 'stats/check-in', label: 'Check-In Stats', icon: 'cart' },
];
const shoppers = { path: 'stats/user', label: 'Shopper Stats', icon: 'people' };

// Both navigation views derive permissions from the current staff session.
export abstract class StaffNavigation {
	private readonly auth = inject(AuthService);
	private readonly settings = inject(AppStateService);
	private readonly isAdmin = toSignal(this.auth.isAdmin$, { initialValue: false });
	private readonly isOwner = toSignal(this.auth.isOwner$, { initialValue: false });
	public readonly showRegistrationReview = toSignal(
		inject(REGISTRATION_REVIEW_READER, { optional: true })
			? this.auth.claimsResolved$.pipe(map((claims) => canReadRegistrationReview(claims ?? undefined)))
			: of(false),
		{ initialValue: false },
	);

	private readonly checkin: Destination = {
		path: 'checkin', label: 'Check in customers', icon: 'bag-check', id: 'checkInNav',
		enabled: toSignal(this.settings.checkinEnabled$, { initialValue: false }),
	};
	private readonly search = { path: 'search', label: 'Search for customers', icon: 'search', id: 'searchNav' };
	private readonly onsite: Destination = {
		path: 'registration', label: 'On-Site Registration', icon: 'storefront', id: 'onSiteRegistrationNav',
		enabled: toSignal(this.settings.onsiteRegistrationEnabled$, { initialValue: false }),
	};
	private readonly preRegister: Destination = {
		path: 'pre-registration', label: 'Pre-Register Customers', icon: 'person-add', id: 'preRegistrationNav',
		enabled: toSignal(this.settings.preRegistrationEnabled$, { initialValue: false }),
	};

	protected readonly landing = computed(() => {
		const tasks: Destination[] = [this.checkin, this.search, this.onsite];
		if (this.isAdmin()) tasks.push(this.preRegister);
		const sections = [{ title: 'Daily tasks', style: 'daily-tasks', links: tasks }];
		if (this.isAdmin()) {
			const links = this.isOwner() ? [...tools, waitingList, ...ownerTools] : tools;
			const stats = [scanRisk, ...reports, shoppers];
			if (this.showRegistrationReview()) stats.unshift(review);
			sections.push({ title: 'Tools', style: 'tools', links }, { title: 'Reports', style: 'reports', links: stats });
		}
		return sections;
	});

	protected readonly sidebar = computed(() => {
		const links: Destination[] = [
			{ path: 'landing', label: 'Home', icon: 'storefront' },
			{ ...this.checkin, path: 'checkin/scan', label: 'Check-in' },
			{ ...this.search, label: 'Search' },
		];
		const registration = this.isAdmin() ? [this.onsite, this.preRegister] : [this.onsite];
		const sections = [{ title: '', links }, { title: 'Registration', links: registration }];
		if (this.isAdmin()) {
			const stats = [...reports, { ...shoppers, label: 'User Stats' }, scanRisk];
			if (this.showRegistrationReview()) stats.push(review);
			sections.push({ title: 'Reports', links: stats }, { title: 'Tools', links: tools });
			if (this.isOwner()) sections.push({ title: 'Owner', links: ownerTools });
		}
		return sections;
	});

	public async signOut(): Promise<void> {
		await this.auth.logout();
	}
}
