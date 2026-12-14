import { Injectable } from '@angular/core';
import { RegistrationGuard } from './registration-guard';

@Injectable({ providedIn: 'root' })
export class RegistrationIncompleteGuard extends RegistrationGuard {
	protected readonly requiresCompletion = true;
}
