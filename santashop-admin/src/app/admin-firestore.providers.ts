import { ModalController } from '@santashop/core/ui';
import { inject, Provider } from '@angular/core';
import {
	AppointmentSlots, AppStateService,
	FIREBASE_APP,
	FIREBASE_FIRESTORE,
	FireRepoLite,
	FirestoreWrapper,
	getShopFirestore,
} from '@santashop/core/admin/firestore';
import { config } from '../config';
import { LookupService } from './shared/services/lookup.service';
import { ScanRiskService } from './shared/services/scan-risk.service';
import { AdminReadRepository } from './shared/services/admin-read-repository.service';

export const ADMIN_FIRESTORE_ROUTE_PROVIDERS: Provider[] = [
	{
		provide: FIREBASE_FIRESTORE,
		useFactory: () => getShopFirestore(inject(FIREBASE_APP), config),
	},
	{ provide: AdminReadRepository, useExisting: FireRepoLite },
	FirestoreWrapper,
	FireRepoLite,
	AppStateService,
	// Open dialogs in the authenticated route's injector, where the appointment service lives.
	ModalController,
	AppointmentSlots,
	LookupService,
	ScanRiskService,
];
