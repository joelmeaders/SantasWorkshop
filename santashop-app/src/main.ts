import { enableProdMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { firebaseApi } from '@santashop/core/customer';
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
