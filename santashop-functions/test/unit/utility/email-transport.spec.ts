import * as fc from 'fast-check';
import { createServer } from 'node:http';
import { SendEmailCommand } from '@aws-sdk/client-ses';
import { expect, it, vi } from 'vitest';
import {
	createEmailSendClient,
	emailSendOptions,
} from '../../../src/utility/email-transport';

const command = (): SendEmailCommand =>
	new SendEmailCommand({
		Source: 'sender@example.com',
		Destination: { ToAddresses: ['customer@example.com'] },
		Message: {
			Subject: { Data: 'Confirmation' },
			Body: { Text: { Data: 'Booked' } },
		},
	});
async function deliveryAttempts(stalled: boolean, retries: number): Promise<number> {
	vi.stubEnv('AWS_MAX_ATTEMPTS', String(retries));
	const controller = new AbortController();
	const timeout = stalled
		? vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
		: undefined;
	let requests = 0;
	const server = createServer((request) => {
		request.resume();
		request.on('end', () => {
			requests++;
			// Fail only after receiving the entire payload.
			if (stalled)
				controller.abort(
					new DOMException('Send budget expired', 'TimeoutError'),
				);
			else request.socket.destroy();
		});
	});
	await new Promise<void>((resolve) =>
		server.listen(0, '127.0.0.1', resolve),
	);
	const address = server.address();
	if (!address || typeof address === 'string')
		throw new Error('Missing port');
	const client = createEmailSendClient({
		region: 'us-west-2',
		credentials: {
			accessKeyId: 'fixture',
			secretAccessKey: 'fixture',
		},
		endpoint: 'http://127.0.0.1:' + address.port,
	});
	try {
		const result = client.send(command(), emailSendOptions());
		if (stalled) {
			await expect(result).rejects.toMatchObject({
				name: 'AbortError',
			});
			expect(timeout).toHaveBeenCalledExactlyOnceWith(25000);
		} else await expect(result).rejects.toThrow();
		return requests;
	} finally {
		timeout?.mockRestore();
		vi.unstubAllEnvs();
		client.destroy();
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
}
it('makes only one delivery attempt on connection loss or timeout regardless of the retry setting', async () => {
	const check = fc.asyncProperty(
		fc.boolean(),
		fc.integer({ min: 1, max: 10 }),
		async (stalled, retries) => {
			expect(await deliveryAttempts(stalled, retries)).toBe(1);
		},
	);
	await fc.assert(check, {
		seed: 20261213,
		numRuns: 6,
		examples: [
			[false, 10],
			[true, 10],
		],
	});
});
