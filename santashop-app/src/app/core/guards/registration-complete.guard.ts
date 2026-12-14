import { Injectable } from '@angular/core';
import { RegistrationGuard } from './registration-guard';

@Injectable({ providedIn: 'root' })
export class RegistrationCompleteGuard extends RegistrationGuard {
	protected readonly requiresCompletion = false;
}
