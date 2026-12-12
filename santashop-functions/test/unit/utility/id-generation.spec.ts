import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { generateId } from '../../../src/utility/id-generation';

describe('id-generation utility', () => {
	it('generates the requested length using only supported characters', () => {
		fc.assert(
			fc.property(fc.integer({ min: 0, max: 128 }), (length) => {
				const id = generateId(length);
				expect(id).toHaveLength(length);
				expect(id).toMatch(/^[A-HJ-NP-Z2-9]*$/u);
			}),
			{ seed: 20261210, numRuns: 50, examples: [[8], [64]] },
		);
	});

	it('builds deterministic output when randomness is stubbed', () => {
		const randomSpy = vi
			.spyOn(Math, 'random')
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0.1)
			.mockReturnValueOnce(0.2)
			.mockReturnValueOnce(0.3);

		const generatedId = generateId(4);

		expect(generatedId).toHaveLength(4);
		expect(generatedId).toBe('ADGK');
		randomSpy.mockRestore();
	});
});
