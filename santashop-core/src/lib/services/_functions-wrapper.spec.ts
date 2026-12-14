import * as fc from 'fast-check';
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
		vi.mocked(httpsCallable).mockImplementation((app, name) =>
			Object.assign((data: unknown) => callable(app, name, data), {
				stream: vi.fn(),
			}),
		);
		TestBed.configureTestingModule({
			providers: [{ provide: FIREBASE_FUNCTIONS, useValue: functions }],
		});
		service = TestBed.inject(FunctionsWrapper);
	});

	it('targets the expected callables without losing the mutation identity or reviewed appointment', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.uuid(),
				fc.uuid(),
				fc.nat(),
				fc.emailAddress(),
				async (mutationId, slotId, id, emailAddress) => {
					vi.clearAllMocks();
					const appointment = {
						mutationId,
						slotId,
						reviewedDateTime: '2026-12-12T17:00:00Z',
					};
					const child = {
						id,
						firstName: 'Holly',
						lastName: 'Bell',
						dateOfBirth: '2020-12-01',
					};
					const profile = {
						firstName: 'Holly',
						lastName: 'Bell',
						zipCode: '80204',
					};
					const email = {
						mutationId,
						emailAddress,
						expectedEmailAddress: 'old@example.test',
					};
					await service.resumeAccountSetup();
					await service.requestPasswordReset(emailAddress);
					await service.changeAccountInformation(profile);
					await service.updateEmailAddress(email);
					await service.saveDraftChild({ mutationId, child });
					await service.deleteDraftChild({ mutationId, childId: id });
					await service.setDraftAppointment(appointment);
					await service.completeRegistration({ mutationId });
					await service.changeRegistrationDateTime(appointment);
					await service.undoRegistration({ mutationId });

					expect(
						callable.mock.calls.map(([app, name, data]) => {
							expect(app).toBe(functions);
							return [name, data];
						}),
					).toEqual([
						['newAccount', { resume: true }],
						['requestPasswordReset', { emailAddress }],
						['changeAccountInformation', profile],
						['updateEmailAddress', email],
						['saveDraftChild', { mutationId, child }],
						['deleteDraftChild', { mutationId, childId: id }],
						['setDraftAppointment', appointment],
						['completeRegistration', { mutationId }],
						['changeRegistrationDateTime', appointment],
						['undoRegistration', { mutationId }],
					]);
				},
			),
			{ seed: 20261213, numRuns: 10 },
		);
	});
});
