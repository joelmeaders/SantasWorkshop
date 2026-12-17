import * as fc from 'fast-check';
import { afterEach, expect, it, vi } from 'vitest';

export const firebase = {
	initializeApp: vi.fn().mockReturnValue('app'),
	initializeAppCheck: vi.fn(),
	getAnalytics: vi.fn().mockReturnValue('analytics'),
	initializeAuth: vi.fn().mockReturnValue('auth'),
	getFunctions: vi.fn().mockReturnValue('functions'),
	connectAuthEmulator: vi.fn(),
	connectFunctionsEmulator: vi.fn(),
	enableProdMode: vi.fn(),
};

export const debug = self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean };

export const localConfig = {
	production: false,
	appCheckEnabled: false,
	appCheckKey: 'app-check-key',
	programYear: 2026,
	shopDays: [12, 13, 15, 16],
	emulatorPorts: {
		auth: 9099,
		functions: 5001,
		firestore: 8080,
		storage: 9199,
	},
};

export function testBootstrap(
	version: string,
	script: (version: string) => string,
	start: (config: typeof localConfig) => Promise<unknown>,
	origin: string,
): void {
	afterEach(() => {
		delete debug.FIREBASE_APPCHECK_DEBUG_TOKEN;
	});

	it('round-trips release names in the service worker URL without adding other parameters', () => {
		fc.assert(
			fc.property(fc.string({ unit: 'grapheme' }), (release) => {
				const url = new URL(script(release), origin);
				expect(url.pathname).toBe('/ngsw-worker.js');
				expect([...url.searchParams]).toEqual([['v', release]]);
				expect(script(release + '-next')).not.toBe(script(release));
			}),
			{
				seed: 20261213,
				numRuns: 25,
				examples: [[version], ['release /?&=']],
			},
		);
	});

	it('uses emulators only locally and never enables App Check debugging in production', async () => {
		const port = fc.integer({ min: 1024, max: 65535 });

		async function verifyMode(
			production: boolean,
			appCheckEnabled: boolean,
			auth: number,
			functions: number,
		): Promise<void> {
			for (const mock of Object.values(firebase)) mock.mockClear();
			delete debug.FIREBASE_APPCHECK_DEBUG_TOKEN;
			const emulatorPorts = {
				...localConfig.emulatorPorts,
				auth,
				functions,
			};
			await start({
				...localConfig,
				production,
				appCheckEnabled,
				emulatorPorts,
			});
			expect(debug.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(
				!production && appCheckEnabled ? true : undefined,
			);
			const {
				initializeAppCheck,
				enableProdMode,
				getAnalytics,
				getFunctions,
				connectAuthEmulator,
				connectFunctionsEmulator,
			} = firebase;
			if (appCheckEnabled)
				expect(initializeAppCheck).toHaveBeenCalledExactlyOnceWith(
					'app',
					expect.objectContaining({
						isTokenAutoRefreshEnabled: true,
					}),
				);
			else expect(initializeAppCheck).not.toHaveBeenCalled();
			expect(enableProdMode).toHaveBeenCalledTimes(Number(production));
			expect(getFunctions).toHaveBeenCalledWith(
				'app',
				production ? origin : 'us-central1',
			);
			if (production) {
				expect(getAnalytics).toHaveBeenCalledExactlyOnceWith('app');
				expect(connectAuthEmulator).not.toHaveBeenCalled();
				expect(connectFunctionsEmulator).not.toHaveBeenCalled();
			} else {
				expect(getAnalytics).not.toHaveBeenCalled();
				expect(connectAuthEmulator).toHaveBeenCalledWith(
					'auth',
					'http://127.0.0.1:' + auth,
					{ disableWarnings: true },
				);
				expect(connectFunctionsEmulator).toHaveBeenCalledWith(
					'functions',
					'127.0.0.1',
					functions,
				);
			}
		}
		const check = fc.asyncProperty(
			fc.boolean(),
			fc.boolean(),
			port,
			port,
			verifyMode,
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 12,
			examples: [
				[true, true, 9099, 5001],
				[true, false, 9099, 5001],
				[false, true, 9099, 5001],
				[false, false, 9099, 5001],
			],
		});
	});
}
