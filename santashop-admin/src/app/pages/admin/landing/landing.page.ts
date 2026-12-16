import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonItem, IonList, IonListHeader, IonRouterLink } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
	alertCircleOutline, bagCheckOutline, calendarOutline, cartOutline, documentTextOutline, exitOutline,
	mailOutline, peopleOutline, personAddOutline, searchOutline, settingsOutline, shieldCheckmarkOutline,
	statsChartOutline, storefrontOutline,
} from 'ionicons/icons';
import { HeaderComponent } from '../../../shared/components/header/header.component';
import { StaffNavigation } from '../../../shared/components/navigation/staff-navigation';
import { AdminTextPipe } from '../../../shared/preferences/admin-text.pipe';

@Component({
	selector: 'admin-landing',
	templateUrl: './landing.page.html',
	styleUrls: ['./landing.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		AdminTextPipe, HeaderComponent, RouterLink, IonRouterLink, IonContent, IonList, IonListHeader, IonItem, IonIcon,
	],
})
export class LandingPage extends StaffNavigation {
	constructor() {
		super();
		addIcons({
			alertCircleOutline, bagCheckOutline, calendarOutline, cartOutline, documentTextOutline, exitOutline,
			mailOutline, peopleOutline, personAddOutline, searchOutline, settingsOutline, shieldCheckmarkOutline,
			statsChartOutline, storefrontOutline,
		});
	}
}
