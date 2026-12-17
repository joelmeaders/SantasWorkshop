import { computed, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import type { IdTokenResult, User, UserCredential } from 'firebase/auth';
import { distinctUntilChanged, map, merge, type Observable, shareReplay, Subject, tap } from 'rxjs';
import {
	emailRecoveryMessage, type Auth,
	type EmailChangeRecoveryDetails, type EmailChangeRequest, type UserEmailUid,
} from '@santashop/models';
import { AuthWrapper } from './_auth-wrapper';
import { FunctionsWrapper } from './_functions-wrapper';

/** A new object for every sign-in boundary, even when the same shopper or staff member returns. */
export interface AuthSession {
	readonly uid: string | null;
}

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
		takeUntilDestroyed(),
		shareReplay(1),
	);
	// Firebase can refresh a User in place. Keep identity events for consumers that must see every sign-out.
	public readonly currentUser = toSignal(this.currentUser$, { equal: () => false });
	public readonly emailAndUid = computed((): UserEmailUid | null => {
		const user = this.currentUser();
		return user ? { emailAddress: user.email, uid: user.uid } : null;
	});

	public async refreshCurrentUser(): Promise<User | null> {
		const user = await this.authWrapper.reloadCurrentUser();
		this.refreshedUser$.next(user);
		return user;
	}

	public readonly getCurrentUserToken = (): Promise<IdTokenResult | null> => this.authWrapper.getCurrentUserToken();

	/** No identity is emitted until the SDK has finished initializing. */
	public readonly session$: Observable<AuthSession> = this.currentUser$.pipe(
		map(user => user?.uid ?? null),
		distinctUntilChanged(),
		map(uid => ({ uid })),
		shareReplay(1),
	);
	public readonly session = toSignal(this.session$);
	public readonly uid$ = this.session$.pipe(map(({ uid }) => uid));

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

	private accountEmail(user: User): string {
		if (!user.email) throw new Error('Sign in with an email address to change your account.');
		return user.email;
	}

	private async verifyPassword(password: string): Promise<User> {
		const user = this.authWrapper.currentUser();
		if (!user) throw new Error('User cannot be null');
		const current = this.requireAccount(user.uid, await this.refreshCurrentUser());
		const credential = await this.login({ emailAddress: this.accountEmail(current), password });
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
				request: { mutationId: crypto.randomUUID(), emailAddress, expectedEmailAddress: this.accountEmail(current) },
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
