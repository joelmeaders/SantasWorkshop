import { enableProdMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { firebaseApi } from '@santashop/core/customer';
import {
	connectFirestoreEmulator,
	getFirestore,
} from 'firebase/firestore/lite';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import {
	bootstrapCustomerApplication,
	FirebaseBootstrapDependencies,
	startCustomerApplication,
} from './bootstrap';
import { config } from './config';
import { firebaseConfig } from './firebase.config';

const firebaseDependencies: FirebaseBootstrapDependencies = {
	...firebaseApi,
	ReCaptchaEnterpriseProvider,
	getStorage,
	connectStorageEmulator,
	getFirestoreLite: getFirestore,
	connectFirestoreLiteEmulator: connectFirestoreEmulator,
};

startCustomerApplication(() =>
	bootstrapCustomerApplication(
		config,
		firebaseConfig,
		firebaseDependencies,
		{ rootComponent: AppComponent, routes },
		bootstrapApplication,
		enableProdMode,
	),
);
