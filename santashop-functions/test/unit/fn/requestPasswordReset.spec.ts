import * as fc from 'fast-check';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import { createBackgroundAdminMock } from '../../helpers/firebase-admin-background.mock';
const send = vi.fn();
const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
type Handler = typeof import('../../../src/fn/requestPasswordReset');
describe('requestPasswordReset handler', () => {
	let db: ReturnType<typeof createBackgroundAdminMock>;
	let reset: Handler['default'];
	const now = Date.parse('2026-09-10T12:00:00Z');
	beforeEach(async () => {
		db = createBackgroundAdminMock();
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(now);
		vi.resetModules();
		vi.doMock('../../../src/utility/email-sending', () => ({
			isEmailSendingEnabled: async () => true,
		}));
		vi.doMock('firebase-admin', () => db.module);
		vi.doMock('@aws-sdk/client-ses', () => ({
			SESClient: class {
				public send = send;
			},
			SendEmailCommand: class {
				constructor(public readonly input: unknown) {}
			},
		}));
		vi.doMock('../../../src/utility/observability', () => ({
			createFunctionLogger: () => log,
		}));
		reset = (
			await vi.importActual<Handler>(
				'../../../src/fn/requestPasswordReset',
			)
		).default;
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	});
	it('rejects malformed email addresses before reserving a claim', async () => {
		vi.clearAllMocks();
		await fc.assert(
			fc.asyncProperty(
				fc.string().filter((value) => !value.includes('@')),
				async (emailAddress) => {
					await expect(
						reset(createCallableRequest({ emailAddress })),
					).rejects.toMatchObject({ code: 'invalid-argument' });
					expect(db.runTransaction).not.toHaveBeenCalled();
					expect(db.getUserByEmail).not.toHaveBeenCalled();
				},
			),
			{ seed: 20261213, numRuns: 12, examples: [['not-an-email']] },
		);
	});
	async function request(id: string): Promise<void> {
		const email = id + '@example.com';
		const emailAddress = '  ' + email.toUpperCase() + '  ';
		const result = await reset(createCallableRequest({ emailAddress }));
		expect(result).toEqual({ accepted: true });
		const logs = Object.values(log).map((entry) => entry.mock.calls);
		const claims = db.transactionSet.mock.calls.map(([, claim]) => claim);
		const trace = JSON.stringify([logs, claims]);
		expect(trace.toLowerCase()).not.toContain(email);
		expect(trace).not.toContain('secret-code');
	}
	it('limits requests for one minute and stores only the hashed address and expiry', async () => {
		const check = fc.asyncProperty(
			fc.uuid(),
			fc.nat(120000),
			fc.boolean(),
			async (id, elapsed, timestamp) => {
				vi.clearAllMocks();
				const email = id + '@example.com';
				const hash = createHash('sha256').update(email).digest('hex');
				const path = 'passwordResetRateLimits/' + hash;
				const previous = new Date(now - elapsed);
				const lastRequestedAt = timestamp
					? { toDate: () => previous }
					: previous;
				db.setDocSnapshot(path, { lastRequestedAt });
				db.getUserByEmail.mockRejectedValue({
					code: 'auth/user-not-found',
				});
				await request(id);
				expect(db.doc).toHaveBeenCalledWith(path);
				expect(db.generatePasswordResetLink).not.toHaveBeenCalled();
				expect(send).not.toHaveBeenCalled();
				if (elapsed < 60000) {
					expect(db.transactionSet).not.toHaveBeenCalled();
					expect(db.getUserByEmail).not.toHaveBeenCalled();
				} else {
					const claim = {
						lastRequestedAt: new Date(now),
						expiresAt: new Date(now + 86400000),
					};
					expect(db.transactionSet).toHaveBeenCalledWith(
						expect.objectContaining({ path }),
						claim,
					);
					expect(db.getUserByEmail).toHaveBeenCalledWith(email);
				}
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 16,
			examples: [
				['limited', 0, false],
				['limited', 59999, true],
				['missing', 60000, false],
			],
		});
	});
	it('acknowledges reservation failures without provider work', async () => {
		vi.clearAllMocks();
		db.runTransaction.mockRejectedValueOnce(new Error('offline'));
		await request('offline');
		expect(db.getUserByEmail).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});
	it('keeps delivery outcomes private and sends from emulators only when explicitly enabled', async () => {
		const mode = fc.constantFrom(
			'send',
			'rejected',
			'emulator',
			'integration',
		);
		const check = fc.asyncProperty(
			mode,
			fc.uuid(),
			async (scenario, id) => {
				vi.clearAllMocks();
				const emulator =
					scenario === 'emulator' || scenario === 'integration';
				vi.stubEnv('FUNCTIONS_EMULATOR', String(emulator));
				vi.stubEnv(
					'SANTASHOP_SEND_EMAILS_FROM_EMULATOR',
					String(scenario === 'integration'),
				);
				const email = id + '@example.com';
				const preferredLanguage =
					scenario === 'rejected' ? 'unknown' : 'es';
				db.setDocSnapshot('users/' + id, { preferredLanguage });
				db.getUserByEmail.mockResolvedValue({ uid: id });
				const origin = emulator
					? 'http://127.0.0.1:9099/emulator/action'
					: 'https://auth.example/reset';
				db.generatePasswordResetLink.mockResolvedValue(
					origin + '?oobCode=secret-code&mode=resetPassword',
				);
				send.mockResolvedValue({ MessageId: 'ses-message' });
				if (scenario === 'rejected')
					send.mockRejectedValue({ code: 'MessageRejected' });
				await request(id);
				const options = { url: 'http://localhost:4100/?mode=sign-in' };
				expect(
					db.generatePasswordResetLink,
				).toHaveBeenCalledExactlyOnceWith(email, options);
				if (scenario === 'emulator') {
					expect(send).not.toHaveBeenCalled();
					return;
				}
				expect(send).toHaveBeenCalledOnce();
				const { input } = send.mock.calls[0][0];
				expect(input).toMatchObject({
					Destination: { ToAddresses: [email] },
					Source: 'noreply@denversantaclausshop.org',
					ReturnPath: 'admin@denversantaclausshop.org',
				});
				if (preferredLanguage === 'es')
					expect(input.Message.Subject.Data).toContain('Restablece');
				expect(input.Message.Body.Text.Data).toContain('secret-code');
				expect(input.Message.Body.Html.Data).toContain(
					'oobCode=secret-code&amp;mode=resetPassword',
				);
			},
		);
		await fc.assert(check, {
			seed: 20261213,
			numRuns: 12,
			examples: [
				['send', 'parent'],
				['emulator', 'local'],
				['integration', 'local'],
				['rejected', 'parent'],
			],
		});
	});
});
