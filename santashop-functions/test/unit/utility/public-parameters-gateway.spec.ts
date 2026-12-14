import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultPublicParameters } from '../../../src/models';
import { PublicParametersGatewayCache } from '../../../src/utility/public-parameters-gateway';
import {
	PUBLIC_PARAMETERS_GATEWAY_URL_ENV,
	publicParametersGatewayUrl,
} from '../../../src/utility/public-parameters';

describe('Public parameters gateway cache', () => {
	const options = { seed: 20261213, numRuns: 15 };
	it('coalesces concurrent cold reads per instance and keeps the same settings for ten seconds', async () => {
		const check = fc.asyncProperty(
			fc.integer({ min: 1, max: 4 }),
			fc.integer({ min: 2, max: 100 }),
			fc.nat(9999),
			async (instances, burst, elapsed) => {
				let now = 1000;
				const settings = {
					...createDefaultPublicParameters(),
					maintenanceModeEnabled: true,
				};
				const fetchSettings = vi.fn().mockResolvedValue({ settings });
				const caches = Array.from(
					{ length: instances },
					() =>
						new PublicParametersGatewayCache(
							fetchSettings,
							() => now,
						),
				);
				const reads = caches.flatMap((cache) =>
					Array.from({ length: burst }, () => cache.read()),
				);
				const expected = {
					settings,
					source: 'fresh',
					lastFreshAt: now,
					waitingList: {
						joiningEnabled: false,
						emailSendingEnabled: false,
					},
				};
				expect(await Promise.all(reads)).toEqual(
					Array(instances * burst).fill(expected),
				);
				now += elapsed;
				for (const cache of caches)
					expect(await cache.read()).toEqual(expected);
				expect(fetchSettings).toHaveBeenCalledTimes(instances);
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				[1, 80, 9999],
				[2, 2, 0],
			],
		});
	});
	it('cannot restore an older waiting list permission when a timed-out request finishes late', async () => {
		vi.useFakeTimers();
		try {
			const settings = createDefaultPublicParameters();
			const enabled = { joiningEnabled: true, emailSendingEnabled: true };
			const disabled = { joiningEnabled: false, emailSendingEnabled: false };
			const older = Promise.withResolvers<{ settings: typeof settings; waitingList: typeof enabled }>();
			const fetchSettings = vi.fn()
				.mockReturnValueOnce(older.promise)
				.mockResolvedValueOnce({ settings, waitingList: disabled });
			const cache = new PublicParametersGatewayCache(fetchSettings);
			const failed = expect(cache.read()).rejects.toThrow('timed out');
			await vi.advanceTimersByTimeAsync(10_000);
			await failed;
			await vi.advanceTimersByTimeAsync(10_000);
			expect((await cache.read()).waitingList).toEqual(disabled);
			older.resolve({ settings, waitingList: enabled });
			await vi.advanceTimersByTimeAsync(1);
			expect(await cache.read()).toMatchObject({ source: 'fresh', waitingList: disabled });
			expect(fetchSettings).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it('serves stale settings only after a successful read and respects each retry boundary until recovery', async () => {
		const check = fc.asyncProperty(
			fc.boolean(),
			fc.integer({ min: 1, max: 6 }),
			fc.nat(1000),
			async (warm, failures, start) => {
				let now = start;
				const settings = createDefaultPublicParameters();
				const fetchSettings = vi.fn();
				const cache = new PublicParametersGatewayCache(
					fetchSettings,
					() => now,
				);
				if (warm) {
					fetchSettings.mockResolvedValueOnce({ settings });
					expect((await cache.read()).source).toBe('fresh');
					now += 10000;
				}
				fetchSettings.mockRejectedValue(new Error('offline'));
				const delays = [10000, 30000, 60000, 300000, 300000, 300000];
				const stale = { source: 'stale', settings, lastFreshAt: start };
				for (const delay of delays.slice(0, failures)) {
					if (warm) expect(await cache.read()).toMatchObject(stale);
					else await expect(cache.read()).rejects.toThrow('offline');
					const attempts = fetchSettings.mock.calls.length;
					now += delay - 1;
					if (warm) expect(await cache.read()).toMatchObject(stale);
					else
						await expect(cache.read()).rejects.toThrow(
							'Public settings are not available.',
						);
					expect(fetchSettings).toHaveBeenCalledTimes(attempts);
					now++;
				}
				const updated = { ...settings, maintenanceModeEnabled: true };
				fetchSettings.mockResolvedValueOnce({ settings: updated });
				expect(await cache.read()).toMatchObject({
					source: 'fresh',
					settings: updated,
					lastFreshAt: now,
				});
				expect(fetchSettings).toHaveBeenCalledTimes(
					Number(warm) + failures + 1,
				);
			},
		);
		await fc.assert(check, {
			...options,
			examples: [
				[true, 3, 0],
				[false, 1, 0],
				[true, 6, 0],
			],
		});
	});
});

describe('Public parameters gateway URL', () => {
	afterEach(() => vi.unstubAllEnvs());
	it('accepts only plain HTTPS origins for the public settings gateway', () => {
		const check = fc.property(fc.uuid(), (id) => {
			const host = 'publicparametersgateway-' + id + '.a.run.app';
			const origin = 'https://' + host;
			vi.stubEnv(PUBLIC_PARAMETERS_GATEWAY_URL_ENV, origin + '/');
			expect(publicParametersGatewayUrl()).toBe(origin);
			for (const invalid of [
				'',
				host,
				'http://' + host,
				'https://other-' + id + '.a.run.app',
				origin + '/path',
				'https://user:pass@' + host,
				origin + '?token=secret',
				origin + '#section',
				origin + ':8443',
			]) {
				vi.stubEnv(PUBLIC_PARAMETERS_GATEWAY_URL_ENV, invalid);
				expect(() => publicParametersGatewayUrl()).toThrow();
			}
		});
		fc.assert(check, {
			seed: 20261213,
			numRuns: 12,
			examples: [['example-uc']],
		});
	});
});
