import { Injectable, inject } from '@angular/core';
import type { IdTokenResult, User, UserCredential } from 'firebase/auth';
import {
	catchError, defer, distinctUntilChanged, filter, map, merge, Observable, of, shareReplay,
	startWith, Subject, switchMap, tap,
} from 'rxjs';
import {
	canCheckInToken, emailRecoveryMessage, isAdminToken, isOwnerToken, type Auth,
	type EmailChangeRecoveryDetails, type EmailChangeRequest, type StaffRole, type UserEmailUid,
} from '@santashop/models';
import { AuthWrapper } from './_auth-wrapper';
import { FunctionsWrapper } from './_functions-wrapper';

interface PendingChange {
	uid: string;
	request: EmailChangeRequest;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
	private readonly authWrapper = inject(AuthWrapper);
	private readonly functionsWrapper = inject(FunctionsWrapper);
	private readonly refreshedUser$ = new Subject<User | null>();
	private pendingEmailChange?: PendingChange;
	private recoveredEmail?: { uid: string; emailAddress: string };

	public get emailChangeRecovery(): { uid: string; emailAddress: string } | undefined {
		return this.authWrapper.currentUser()?.uid === this.recoveredEmail?.uid ? this.recoveredEmail : undefined;
	}

	public readonly currentUser$: Observable<User | null> = merge(
		this.authWrapper.authState().pipe(distinctUntilChanged()), this.refreshedUser$,
	).pipe(
		tap((user) => {
			if (user?.uid !== this.recoveredEmail?.uid) this.recoveredEmail = undefined;
		}),
		shareReplay(1),
	);

	public async refreshCurrentUser(): Promise<User | null> {
		const user = await this.authWrapper.reloadCurrentUser();
		this.refreshedUser$.next(user);
		return user;
	}

	public readonly getCurrentUserToken = (): Promise<IdTokenResult | null> => this.authWrapper.getCurrentUserToken();

	public readonly emailAndUid$: Observable<UserEmailUid | null> = this.currentUser$.pipe(
		map((user) => user ? { emailAddress: user.email, uid: user.uid } : null),
		distinctUntilChanged(),
		shareReplay(1),
	);

	/** No identity is emitted until the SDK has finished initializing. */
	public readonly uid$: Observable<string | null> = this.currentUser$.pipe(
		map((user) => user?.uid ?? null), distinctUntilChanged(), shareReplay(1),
	);

	/** Pending claims clear visible privileges. Guards wait for claimsResolved$. */
	private readonly claimsState$ = this.currentUser$.pipe(
		switchMap((user) => {
			const signedOut = { loading: false, claims: null };
			if (!user) return of(signedOut);
			return defer(() => user.getIdTokenResult(false)).pipe(
				map(({ claims }) => ({ loading: false, claims })),
				catchError(() => of(signedOut)),
				startWith({ loading: true, claims: null }),
			);
		}),
		shareReplay(1),
	);
	public readonly claimsResolved$ = this.claimsState$.pipe(filter((state) => !state.loading), map((state) => state.claims));
	private readonly claims$ = this.claimsState$.pipe(map((state) => state.claims));
	public readonly roles$: Observable<StaffRole[]> = this.claims$.pipe(
		map((claims) => Array.isArray(claims?.['roles']) ? claims['roles'] as StaffRole[] : []),
	);
	public readonly isOwner$ = this.claims$.pipe(map(isOwnerToken));
	public readonly isAdmin$ = this.claims$.pipe(map(isAdminToken));
	public readonly isCheckin$ = this.claims$.pipe(map(canCheckInToken));
	public readonly isElevated$ = this.isCheckin$;

	public hasRole(role: StaffRole): Observable<boolean> {
		return this.claims$.pipe(map((claims) =>
			isAdminToken(claims) || (Array.isArray(claims?.['roles']) && claims['roles'].includes(role)),
		));
	}

	public async reauthenticate(password: string): Promise<void> {
		const user = this.authWrapper.currentUser();
		if (!user) throw new Error('User must be signed in.');
		await this.authWrapper.reauthenticateWithPassword(user, password);
		await this.confirmSession(user);
	}

	private requireAccount(uid: string, user = this.authWrapper.currentUser()): User {
		if (user?.uid !== uid) throw new Error('The signed-in account changed. Sign in again.');
		return user;
	}

	private async confirmSession(user: User): Promise<void> {
		await user.getIdToken(true);
		this.requireAccount(user.uid);
	}

	public async resetPassword(emailAddress: string): Promise<void> {
		await this.functionsWrapper.requestPasswordReset(emailAddress);
	}

	private async verifyPassword(password: string): Promise<User> {
		const user = this.authWrapper.currentUser();
		if (!user) throw new Error('User cannot be null');
		const current = this.requireAccount(user.uid, await this.refreshCurrentUser());
		const credential = await this.login({ emailAddress: current.email!, password });
		this.requireAccount(current.uid);
		return this.requireAccount(current.uid, credential.user);
	}

	public async changePassword(oldPassword: string, newPassword: string): Promise<void> {
		const current = await this.verifyPassword(oldPassword);
		await this.authWrapper.updatePassword(current, newPassword);
	}

	public async changeEmailAddress(password: string, newEmailAddress: string): Promise<void> {
		this.recoveredEmail = undefined;
		const current = await this.verifyPassword(password);
		await this.confirmSession(current);
		const emailAddress = newEmailAddress.trim().toLowerCase();
		if (this.pendingEmailChange?.uid !== current.uid || this.pendingEmailChange.request.emailAddress !== emailAddress) {
			this.pendingEmailChange = {
				uid: current.uid,
				request: { mutationId: crypto.randomUUID(), emailAddress, expectedEmailAddress: current.email! },
			};
		}
		const change = this.pendingEmailChange;
		try {
			await this.functionsWrapper.updateEmailAddress(change.request);
		} catch (error) {
			return this.recoverEmail(change, password, error);
		}
		this.requireAccount(change.uid);
		const signedIn = await this.login({ emailAddress: newEmailAddress, password });
		this.requireAccount(change.uid, signedIn.user);
		this.requireAccount(change.uid, await this.refreshCurrentUser());
		if (this.pendingEmailChange === change) this.pendingEmailChange = undefined;
	}

	private async recoverEmail(change: PendingChange, password: string, error: unknown): Promise<never> {
		const { uid, request } = change;
		const { emailAddress } = request;
		const details = (error as { details?: Partial<EmailChangeRecoveryDetails> })?.details;
		if (details?.reason === 'email-change-incomplete' && details.targetEmailAddress === emailAddress && details.mutationId)
			change.request = { ...request, mutationId: details.mutationId };

		// Admin email changes can invalidate the token and make reload sign out.
		let retry: boolean;
		try {
			const identity = await this.refreshCurrentUser();
			retry = identity?.uid === uid && identity.email === emailAddress;
		} catch (reloadError) {
			const code = (reloadError as { code?: string })?.code;
			retry = code === 'auth/user-token-expired' || code === 'auth/invalid-user-token';
		}
		const active = this.authWrapper.currentUser();
		if (!retry || (active && active.uid !== uid)) throw error;
		let recovered: UserCredential;
		try {
			recovered = await this.login({ emailAddress, password });
		} catch {
			throw error;
		}
		if (recovered.user.uid !== uid) {
			await this.authWrapper.signOut();
			throw new Error('Email recovery did not match the original account. Sign in again.', { cause: error });
		}
		if (this.authWrapper.currentUser()?.uid !== uid) throw error;
		this.recoveredEmail = { uid, emailAddress };
		this.refreshedUser$.next(recovered.user);
		throw Object.assign(new Error(emailRecoveryMessage(emailAddress), { cause: error }), {
			emailChangeRecovery: this.recoveredEmail,
		});
	}

	public login({ emailAddress, password }: Auth): Promise<UserCredential> {
		return this.authWrapper.signInWithEmailAndPassword(emailAddress, password);
	}

	public async logout(reload = true): Promise<void> {
		await this.authWrapper.signOut();
		if (reload) document.location.reload();
	}
}
