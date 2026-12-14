import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	classifyDuplicateScan,
	fingerprintRegistrationCode,
} from '../../../src/utility/registration-scan';

describe('registration scan classification', () => {
	const prior = new Date('2025-12-10T18:00:00.000Z');

	it('flags duplicates only after the five minute grace period', () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 86400 }), (seconds) => {
				const scan = new Date(prior.getTime() + seconds * 1000);
				expect(classifyDuplicateScan(prior, scan)).toBe(
					seconds <= 300 ? 'duplicate-accidental' : 'duplicate-risk',
				);
			}),
			{ seed: 20261213, examples: [[299], [300], [301]] },
		);
	});

	it('creates a stable fingerprint without retaining the code', () => {
		const code = 'ABCD2345';
		const fingerprint = fingerprintRegistrationCode(code);

		expect(fingerprint).toHaveLength(64);
		expect(fingerprint).toBe(fingerprintRegistrationCode(code));
		expect(fingerprint).not.toContain(code);
	});
});
