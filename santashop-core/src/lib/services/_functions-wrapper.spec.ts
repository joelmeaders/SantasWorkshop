import { TestBed } from '@angular/core/testing';
import { httpsCallable, type Functions } from 'firebase/functions';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIREBASE_FUNCTIONS } from '../tokens';
import { FunctionsWrapper } from './_functions-wrapper';

describe('FunctionsWrapper', () => {
	let service: FunctionsWrapper;
	const functions = {} as Functions;
	const callable = vi.fn();

	beforeEach(() => {
		vi.mocked(httpsCallable).mockReset();
		callable.mockReset().mockResolvedValue({ data: true });
		vi.mocked(httpsCallable).mockReturnValue(callable as never);
		TestBed.configureTestingModule({
			providers: [{ provide: FIREBASE_FUNCTIONS, useValue: functions }],
		});
		service = TestBed.inject(FunctionsWrapper);
	});

	it('creates a callable against the configured Functions instance', () => {
		expect(service.callableWrapper('testCallable')).toBe(callable);
		expect(httpsCallable).toHaveBeenCalledWith(functions, 'testCallable');
	});
});
