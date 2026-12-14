import { Injectable, inject } from '@angular/core';
import { httpsCallable, type HttpsCallable, type HttpsCallableResult } from 'firebase/functions';
import type { ChangeUserInfo, EmailChangeRequest, ToyType } from '@santashop/models';
import { FIREBASE_FUNCTIONS } from '../tokens';

export type { HttpsCallable, HttpsCallableResult } from 'firebase/functions';

export function createMutationId(): string {
	if (typeof globalThis.crypto?.randomUUID === 'function') {
		return globalThis.crypto.randomUUID();
	}
	const random = globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
	return `mutation_${Date.now()}_${random.toString(36)}`;
}

interface Mutation {
	mutationId: string;
}

interface Appointment extends Mutation {
	slotId: string;
	reviewedDateTime?: string;
}

interface SaveChild extends Mutation {
	child: { id: number; firstName: string; lastName: string; dateOfBirth: string; toyType?: ToyType };
}

@Injectable({ providedIn: 'root' })
export class FunctionsWrapper {
	private readonly functions = inject(FIREBASE_FUNCTIONS);

	public readonly callableWrapper = <Request, Response>(name: string): HttpsCallable<Request, Response> =>
		httpsCallable(this.functions, name);

	// Bind the data contract once, but resolve the Firebase callable only when invoked.
	private command<Request, Response = true>(name: string): (data: Request) => Promise<HttpsCallableResult<Response>> {
		return (data) => this.callableWrapper<Request, Response>(name)(data);
	}

	public readonly updateEmailAddress = <Response>(request: EmailChangeRequest): Promise<HttpsCallableResult<Response>> =>
		this.callableWrapper<EmailChangeRequest, Response>('updateEmailAddress')(request);

	public readonly resumeAccountSetup = (): Promise<HttpsCallableResult<string>> =>
		this.callableWrapper<{ resume: true }, string>('newAccount')({ resume: true });

	public readonly requestPasswordReset = (emailAddress: string): Promise<HttpsCallableResult<{ accepted: true }>> =>
		this.callableWrapper<{ emailAddress: string }, { accepted: true }>('requestPasswordReset')({ emailAddress });

	public readonly changeAccountInformation = this.command<ChangeUserInfo, unknown>('changeAccountInformation');
	public readonly undoRegistration = this.command<Mutation & { uid?: string }>('undoRegistration');
	public readonly changeRegistrationDateTime =
		this.command<Appointment & { registrationUid?: string }>('changeRegistrationDateTime');
	public readonly saveDraftChild = this.command<SaveChild>('saveDraftChild');
	public readonly deleteDraftChild = this.command<Mutation & { childId: number }>('deleteDraftChild');
	public readonly setDraftAppointment = this.command<Appointment>('setDraftAppointment');
	public readonly completeRegistration = this.command<Mutation>('completeRegistration');
}
