import { AdminTextPipe } from '../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AppStateService } from '@santashop/core/admin/firestore';

import { RouterLinkActive, RouterLink } from '@angular/router';
import { addIcons } from 'ionicons';
import {
	storefrontOutline,
	bagCheckOutline,
	searchOutline,
} from 'ionicons/icons';
import {
	IonRouterLink,
	IonRouterOutlet,
	IonFooter,
	IonToolbar,
	IonTabBar,
	IonTabButton,
	IonIcon,
	IonLabel,
} from '@ionic/angular/standalone';

@Component({
	selector: 'admin-admin',
	templateUrl: './admin.page.html',
	styleUrls: ['./admin.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe,
		RouterLinkActive,
		RouterLink,
		IonRouterLink,
		IonRouterOutlet,
		IonFooter,
		IonToolbar,
		IonTabBar,
		IonTabButton,
		IonIcon,
		IonLabel,
	],
})
export class AdminPage {
	public readonly checkinEnabled = toSignal(inject(AppStateService).checkinEnabled$, { initialValue: false });

	constructor() {
		addIcons({ storefrontOutline, bagCheckOutline, searchOutline });
	}
}
