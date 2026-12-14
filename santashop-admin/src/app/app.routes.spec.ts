import * as fc from 'fast-check';
import { elevatedUserGuard } from './auth.guards';
import { TestBed } from '@angular/core/testing';
import {
	CanActivateFn,
	CanMatchFn,
	Route,
	Router,
	Routes,
} from '@angular/router';
import { User, IdTokenResult } from 'firebase/auth';
import { AuthWrapper, FunctionsWrapper } from '@santashop/core/admin';
import { BehaviorSubject, Subject, firstValueFrom, Observable } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminRoutes } from './admin.routes';
import { routes } from './app.routes';

describe('app routes', () => {
	const currentUser$ = new BehaviorSubject<unknown>(null);
	const createUrlTree = vi.fn((commands: unknown[]) => ({ commands }));

	beforeEach(() => {
		currentUser$.next(null);
		createUrlTree.mockClear();
		TestBed.configureTestingModule({
			providers: [
				{
					provide: AuthWrapper,
					useValue: {
						authState: (): Observable<User | null> =>
							currentUser$ as Observable<User | null>,
					},
				},
				{ provide: FunctionsWrapper, useValue: {} },
				{ provide: Router, useValue: { createUrlTree } },
			],
		});
	});

	const runGuard = async (
		guard: CanActivateFn | CanMatchFn,
	): Promise<unknown> => {
		const result = TestBed.runInInjectionContext(() =>
			(guard as (route: never, state: never) => unknown)(
				{} as never,
				{} as never,
			),
		);
		return firstValueFrom(result as Observable<unknown>);
	};

	const user = (
		claims: Record<string, unknown>,
	): { getIdTokenResult: ReturnType<typeof vi.fn> } => ({
		getIdTokenResult: vi.fn().mockResolvedValue({ claims }),
	});

	it('keeps the Firestore-backed admin workspace behind a lazy route boundary', () => {
		const admin = routes.find((route) => route.path === 'admin');

		expect(admin).toEqual(
			expect.objectContaining({
				path: 'admin',
				canMatch: [expect.any(Function)],
				loadChildren: expect.any(Function),
			}),
		);
		expect(admin?.children).toBeUndefined();
	});

	it('enforces staff, admin and owner access at the workspace and every destination', async () => {
		const signIn = routes.find((route) => route.path === '')
			?.canActivate?.[0] as CanActivateFn;
		const workspace = routes.find((route) => route.path === 'admin')
			?.canMatch?.[0] as CanMatchFn;
		const shell = adminRoutes.find(
			(route) => route.path === '' && route.loadComponent,
		);
		const children = shell?.children;
		expect(
			children?.find((r) => r.path === 'app-settings')?.canActivate,
		).toHaveLength(1);
		const home = { commands: ['/'] };
		const landing = { commands: ['/admin/landing'] };
		const roles = fc.subarray([
			'admin',
			'checkin',
			'stats',
			'registration-review',
		]);
		await fc.assert(
			fc.asyncProperty(fc.boolean(), roles, async (owner, roles) => {
				currentUser$.next(user({ owner, roles }));
				const admin = owner || roles.includes('admin');
				const staff = admin || roles.includes('checkin');
				expect(await runGuard(signIn)).toEqual(
					staff ? { commands: ['/admin'] } : true,
				);
				expect(await runGuard(workspace)).toEqual(staff ? true : home);
				if (!staff) return;
				const groups = [
					{
						paths: ['checkin', 'search', 'registration'],
						expected: true,
					},
					{
						paths: [
							'pre-registration',
							'resend-email',
							'schedule-editor',
							'email-templates',
							'users',
							'stats/scan-risk',
							'stats/registration',
							'stats/check-in',
							'stats/user',
						],
						expected: admin || home,
					},
					{
						paths: ['app-settings', 'owner-operations'],
						expected: owner || landing,
					},
				];
				for (const { paths, expected } of groups) {
					for (const path of paths) {
						let nested = children;
						let result: unknown = true;
						for (const segment of path.split('/')) {
							const route: Route | undefined = nested?.find(
								(candidate) => candidate.path === segment,
							);
							expect(route, path).toBeDefined();
							for (const guard of route?.canActivate ?? []) {
								result = await runGuard(guard as CanActivateFn);
								if (result !== true) break;
							}
							if (result !== true) break;
							nested = route?.children;
						}
						expect(result, path).toEqual(expected);
					}
				}
			}),
			{
				seed: 20261213,
				numRuns: 24,
				examples: [
					[true, []],
					[false, ['checkin']],
					[false, ['admin']],
					[false, ['admin', 'checkin']],
					[false, []],
				],
			},
		);
		currentUser$.next(null);
		expect(await runGuard(signIn)).toBe(true);
		expect(await runGuard(workspace)).toEqual(home);
	});
	it('declares every operational destination inside the lazy admin tree', async () => {
		const shell = adminRoutes.find(
			(route) => route.path === '' && route.loadComponent,
		);
		const paths = shell?.children?.map((route) => route.path) ?? [];

		expect(paths).toEqual(
			expect.arrayContaining([
				'landing',
				'checkin',
				'search',
				'registration',
				'pre-registration',
				'resend-email',
				'schedule-editor',
				'email-templates',
				'owner-operations',
				'users',
			]),
		);
		const stats = shell?.children?.find((route) => route.path === 'stats');
		expect(
			stats?.children?.every(
				(route) => typeof route.loadComponent === 'function',
			),
		).toBe(true);
	});

	it('keeps scanner, review, and reports under the persistent quick-action shell', () => {
		const shell = adminRoutes.find(
			(route) => route.path === '' && route.loadComponent,
		);
		expect(adminRoutes).toHaveLength(1);
		const checkin = shell?.children?.find(
			(route) => route.path === 'checkin',
		);
		expect(checkin?.children?.map((route) => route.path)).toEqual(
			expect.arrayContaining([
				'scan',
				'review',
				'confirmation',
				'duplicate/:uid',
			]),
		);
		const stats = shell?.children?.find((route) => route.path === 'stats');
		expect(stats?.canActivate).toHaveLength(1);
	});
	it('resolves every configured lazy page component', async () => {
		const candidates = collectComponentRoutes(adminRoutes);
		const components = await Promise.all(
			candidates.map((route) =>
				(route.loadComponent as () => Promise<unknown>)(),
			),
		);

		expect(components).toHaveLength(candidates.length);
		expect(
			components.every((component) => typeof component === 'function'),
		).toBe(true);
	});
	it('waits for SDK initialization and cancels a prior identity token while guarding navigation', async () => {
		const sdk = new Subject<User | null>();
		TestBed.overrideProvider(AuthWrapper, {
			useValue: { authState: (): Observable<User | null> => sdk },
		});
		const outcomes: unknown[] = [];
		const pending = runGuard(elevatedUserGuard).then((result) => {
			outcomes.push(result);
			return result;
		});
		await Promise.resolve();
		expect(outcomes).toEqual([]);
		let resolve!: (token: IdTokenResult) => void;
		const token = new Promise<IdTokenResult>((done) => {
			resolve = done;
		});
		sdk.next({
			uid: 'a',
			getIdTokenResult: vi.fn().mockReturnValue(token),
		} as unknown as User);
		await Promise.resolve();
		expect(outcomes).toEqual([]);
		sdk.next(null);
		expect(await pending).toEqual({ commands: ['/'] });
		resolve({ claims: { owner: true } } as unknown as IdTokenResult);
		await Promise.resolve();
		expect(outcomes).toEqual([{ commands: ['/'] }]);
		sdk.next({
			uid: 'b',
			getIdTokenResult: vi
				.fn()
				.mockResolvedValue({ claims: { roles: ['checkin'] } }),
		} as unknown as User);
		expect(await runGuard(elevatedUserGuard)).toBe(true);
	});
});

function collectComponentRoutes(routesToInspect: Routes): Route[] {
	return routesToInspect.flatMap((route) => [
		...(route.loadComponent ? [route] : []),
		...collectComponentRoutes(route.children ?? []),
	]);
}
