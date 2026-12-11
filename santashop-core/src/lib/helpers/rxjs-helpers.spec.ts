import * as fc from 'fast-check';
import { firstValueFrom, of, toArray } from 'rxjs';
import { describe, expect, it } from 'vitest';
import {
	filterNil,
	inputIsNotNullOrUndefinedTypeGuard,
	pluckFilterNil,
} from './rxjs-helpers';

const value = fc.oneof(
	fc.string(),
	fc.integer(),
	fc.boolean(),
	fc.constant(null),
	fc.constant(undefined),
);

describe('rxjs helpers', () => {
	it('retains every non-nullish value, including falsey values', async () => {
		await fc.assert(
			fc.asyncProperty(fc.array(value), async (values) => {
				const expected = values.filter(
					(item) => item !== null && item !== undefined,
				);
				expect(
					values.filter(inputIsNotNullOrUndefinedTypeGuard),
				).toEqual(expected);
				expect(
					await firstValueFrom(
						of(...values).pipe(filterNil(), toArray()),
					),
				).toEqual(expected);
			}),
			{
				seed: 20261210,
				numRuns: 60,
				examples: [[[null, 0, undefined, false, '', 'value']]],
			},
		);
	});
	it('plucks values while skipping nullish source and property values', async () => {
		const item = fc.oneof(
			value.map((v) => ({ value: v })),
			fc.constant(null),
			fc.constant(undefined),
			fc.constant({ value: undefined }),
		);
		await fc.assert(
			fc.asyncProperty(fc.array(item), async (values) => {
				const expected = values.flatMap((item) =>
					item?.value == null ? [] : [item.value],
				);
				expect(
					await firstValueFrom(
						of(...values).pipe(pluckFilterNil('value'), toArray()),
					),
				).toEqual(expected);
			}),
			{ seed: 20261210, numRuns: 60 },
		);
	});
});
