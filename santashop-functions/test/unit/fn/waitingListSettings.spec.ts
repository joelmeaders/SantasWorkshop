import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCallableRequest } from '../../helpers/callable-context';
import {
	publishWaitingListSettings,
	readWaitingListSettings,
} from '../../../src/fn/waitingListSettings';

const remote = vi.hoisted(() => ({
	getTemplate: vi.fn(),
	validateTemplate: vi.fn(),
	publishTemplate: vi.fn(),
}));
vi.mock('../../../src/firebase-admin', () => ({
	default: { remoteConfig: () => remote },
}));

describe('owner waiting list controls', () => {
	const settings = { joiningEnabled: true, emailSendingEnabled: false };
	const owner = { owner: true };
	const publish = (expectedEtag = 'old') =>
		publishWaitingListSettings(
			createCallableRequest({ settings, expectedEtag }, owner),
		);
	const unrelated = { defaultValue: { value: 'preserve' } };
	beforeEach(() => {
		remote.getTemplate.mockResolvedValue({
			etag: 'old',
			parameters: { unrelated },
		});
	});
	it('publishes only the waiting list controls and reports the confirmed version', async () => {
		remote.publishTemplate.mockResolvedValue({
			etag: 'new',
			version: { versionNumber: '2' },
		});
		await expect(publish()).resolves.toEqual({
			settings,
			etag: 'new',
			version: '2',
		});
		expect(remote.publishTemplate).toHaveBeenCalledWith({
			etag: 'old',
			parameters: {
				unrelated,
				santashop_waiting_list: {
					valueType: 'JSON',
					defaultValue: { value: JSON.stringify(settings) },
				},
			},
		});
	});
	it('reads the published settings and version together', async () => {
		remote.getTemplate.mockResolvedValue({
			etag: 'v1',
			version: { versionNumber: '1' },
			parameters: {
				santashop_waiting_list: {
					valueType: 'JSON',
					defaultValue: { value: JSON.stringify(settings) },
				},
			},
		});
		await expect(
			readWaitingListSettings(createCallableRequest({}, owner)),
		).resolves.toEqual({ settings, etag: 'v1', version: '1' });
	});
	it.each([
		['*', 'invalid-argument'],
		[' * ', 'invalid-argument'],
		['stale', 'aborted'],
	])('rejects version %s without publishing', async (etag, code) => {
		await expect(publish(etag)).rejects.toMatchObject({ code });
		expect(remote.publishTemplate).not.toHaveBeenCalled();
	});
	it('refuses to shadow grouped controls', async () => {
		remote.getTemplate.mockResolvedValue({
			etag: 'old',
			parameters: {},
			parameterGroups: {
				season: { parameters: { santashop_waiting_list: unrelated } },
			},
		});
		await expect(publish()).rejects.toMatchObject({
			code: 'failed-precondition',
		});
		expect(remote.publishTemplate).not.toHaveBeenCalled();
	});
	it.each([
		['remote-config/aborted', 'aborted'],
		['timeout', 'unavailable'],
	])('reports %s without retrying a write', async (error, code) => {
		remote.publishTemplate.mockRejectedValue({ code: error });
		await expect(publish()).rejects.toMatchObject({ code });
		expect(remote.publishTemplate).toHaveBeenCalledOnce();
	});
});
