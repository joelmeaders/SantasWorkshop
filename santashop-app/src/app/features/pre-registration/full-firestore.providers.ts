import { inject, Provider } from '@angular/core';
import {
	FIREBASE_APP, FIREBASE_FIRESTORE, FIREBASE_STORAGE, StorageWrapper, FireRepoLite, FirestoreWrapper, initializeFullFirestore,
} from '@santashop/core';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { CheckedInGuard } from '../../core/guards/checked-in.guard';
import { RegistrationCompleteGuard } from '../../core/guards/registration-complete.guard';
import { RegistrationIncompleteGuard } from '../../core/guards/registration-incomplete.guard';
import { CheckinService } from '../../core/services/checkin.service';
import { EmailChangeRecoveryService } from '../../core/services/email-change-recovery.service';
import { PreRegistrationService } from '../../core/services/pre-registration.service';
import { RegistrationSession } from '../../core/services/registration-session';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { CUSTOMER_APP_CONFIG } from '../../core/tokens/customer-runtime.token';
import { provideShopperAccessWatch } from './shopper-access-watch';

export const FULL_FIRESTORE_ROUTE_PROVIDERS: Provider[] = [
	{
		provide: FIREBASE_FIRESTORE,
		useFactory: () =>
			initializeFullFirestore(
				inject(FIREBASE_APP),
				inject(CUSTOMER_APP_CONFIG),
				{ connectFirestoreEmulator, getFirestore },
			),
	},
	provideShopperAccessWatch(),
	FirestoreWrapper,
	FireRepoLite,
	RegistrationSession,
	PreRegistrationService,
	StorageWrapper,
	{
		provide: FIREBASE_STORAGE,
		useFactory: (): FirebaseStorage => {
			const { production, emulatorPorts } = inject(CUSTOMER_APP_CONFIG);
			const storage = getStorage(inject(FIREBASE_APP));
			if (!production) connectStorageEmulator(storage, '127.0.0.1', emulatorPorts.storage);
			return storage;
		},
	},
	CheckinService,
	EmailChangeRecoveryService,
	CheckedInGuard,
	RegistrationCompleteGuard,
	RegistrationIncompleteGuard,
];
