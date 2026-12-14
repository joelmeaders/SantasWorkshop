import { createComponentWithoutTemplate } from '../../../../../../test-helpers/vitest';

import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import { ReportFreshnessComponent } from './report-freshness.component';

it('flags only current-season reports older than their freshness limit', () => {
	const now = Date.UTC(2026, 11, 13);
	const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
	try {
		const componentRef = createComponentWithoutTemplate(
			ReportFreshnessComponent,
		);
		const report = componentRef.instance;
		expect(report.date()).toBeUndefined();
		expect(report.isOld()).toBe(false);
		fc.assert(
			fc.property(
				fc.boolean(),
				fc.integer({ min: 1, max: 72 }),
				fc.integer({ min: -1, max: 1 }),
				(current, limit, offset) => {
					componentRef.setInput('currentSeason', current);
					componentRef.setInput('maxAgeHours', limit);
					componentRef.setInput(
						'calculatedAt',
						new Date(now - limit * 3600000 - offset),
					);
					expect(report.isOld()).toBe(current && offset > 0);
				},
			),
			{
				seed: 20261213,
				numRuns: 18,
				examples: [
					[true, 36, 0],
					[true, 36, 1],
					[false, 36, 1],
				],
			},
		);
	} finally {
		clock.mockRestore();
	}
});
