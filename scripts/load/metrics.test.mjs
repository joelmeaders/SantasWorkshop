import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RunJournal, arrivals, percentile } from './metrics.mjs';
import { enforceBudget, costCeiling } from './monitor.mjs';
import { checkInFixture, onsiteFixture } from './config.mjs';
import { CustomerApi } from './customer.mjs';

const journal = () =>
	new RunJournal(
		join(mkdtempSync(join(tmpdir(), 'santashop-load-')), 'events.jsonl'),
	);

test('nearest rank percentiles retain slow tail and incomplete attempts', async () => {
	assert.equal(percentile([], 0.99), null);
	assert.equal(percentile([...Array(98).fill(100), 2500, 3000], 0.99), 2500);
	const log = journal();
	await assert.rejects(
		log.measure('phase', 'call', async () => {
			throw new Error('failure');
		}),
	);
	assert.equal(log.summary()[0].attempts, 1);
	assert.equal(log.summary()[0].successful, 0);
	assert.equal(log.summary()[0].unexpectedErrors, 1);
	assert.match(log.stopReason, /1%/);
	assert.ok(readFileSync(log.path, 'utf8').includes('request'));
});

test('expected aborts and duplicate rejections remain visible without stopping arrivals', async () => {
	const log = journal();
	for (const code of ['AbortError', 'ALREADY_EXISTS']) {
		await assert.rejects(
			log.measure(
				'fault',
				'call',
				async () => {
					const error = new Error();
					error.name = code;
					throw error;
				},
				[code],
			),
		);
	}
	assert.equal(log.stopReason, undefined);
	assert.equal(log.summary()[0].unexpectedErrors, 0);
});

test('open-loop arrivals launch before preceding journeys finish', async () => {
	const log = journal();
	let active = 0;
	let peak = 0;
	await arrivals(log, 'phase', 4, 400, async () => {
		peak = Math.max(peak, ++active);
		await new Promise((resolve) => setTimeout(resolve, 450));
		active--;
	});
	assert.ok(peak > 1);
	assert.equal(
		log.events.filter((e) => e.type === 'journey-attempt').length,
		4,
	);
	assert.equal(
		log.events.filter((e) => e.type === 'journey-complete').length,
		4,
	);
});

test('in-flight ceiling stops without silently lowering traffic', async () => {
	const log = journal();
	await assert.rejects(
		arrivals(
			log,
			'phase',
			3,
			20,
			async () => new Promise((resolve) => setTimeout(resolve, 40)),
			{ maxInFlight: 1 },
		),
	);
	assert.match(log.stopReason, /target/);
	assert.equal(
		log.events.filter((e) => e.type === 'journey-attempt').length,
		1,
	);
});

test('expired isolation proof stops new calls before network access', async () => {
	const log = journal();
	log.isolationExpiresAt = Date.now() - 1;
	const api = new CustomerApi(
		{
			projectId: 'santas-workshop-test',
			apiKey: 'key',
			appId: '1:123:web:abc',
			storageBucket: 'santas-workshop-test.appspot.com',
			customerOrigin: 'https://test.denversantaclausshop.org',
			adminOrigin: 'https://santas-workshop-test.web.app',
		},
		() => {
			throw new Error('Must not request a token');
		},
		log,
	);
	await assert.rejects(api.call('phase', 'newAccount', {}), /proof expired/);
});

test('budget has no free-tier credits and blocks missing limits or exhausted reserve', () => {
	assert.throws(
		() => costCeiling({ functions: [{ serviceConfig: {} }] }, 0),
		/missing/,
	);
	const cost = costCeiling(
		{
			functions: [
				{
					serviceConfig: {
						availableCpu: '1',
						availableMemory: '256M',
						maxInstanceCount: 5,
					},
				},
			],
		},
		120,
		3600,
	);
	assert.ok(cost.projectedCeilingUsd > cost.elapsedCeilingUsd);
	assert.equal(cost.actualBilledUsd, null);
	assert.throws(() => enforceBudget({ elapsedCeilingUsd: 20 }), /\$20/);
	assert.throws(
		() =>
			enforceBudget(
				{ elapsedCeilingUsd: 6, projectedCeilingUsd: 20 },
				true,
			),
		/\$20/,
	);
});

test('QR retrieval authorizes metadata before using the application download URL', async (t) => {
	const observed = [];
	t.mock.method(globalThis, 'fetch', async (url, options) => {
		observed.push({ url, headers: options.headers });
		if (observed.length === 1)
			return Response.json({
				name: 'registrations/parent/qr.png',
				bucket: 'santas-workshop-test.appspot.com',
				downloadTokens: 'download-token',
			});
		return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
	});
	const api = new CustomerApi(
		{
			projectId: 'santas-workshop-test',
			apiKey: 'key',
			appId: '1:123:web:abc',
			storageBucket: 'santas-workshop-test.appspot.com',
			customerOrigin: 'https://test.denversantaclausshop.org',
			adminOrigin: 'https://santas-workshop-test.web.app',
		},
		() => 'app-check-token',
		journal(),
	);
	await api.readQr(
		'qr',
		{ uid: 'parent', idToken: 'id-token' },
		{
			qrcode: 'ABCD2345',
			qrCodeStoragePath: 'registrations/parent/qr.png',
		},
	);
	assert.equal(observed.length, 2);
	assert.equal(observed[0].headers.Authorization, 'Firebase id-token');
	assert.equal(observed[0].headers['X-Firebase-AppCheck'], 'app-check-token');
	assert.equal(new URL(observed[0].url).search, '');
	assert.equal(new URL(observed[1].url).searchParams.get('alt'), 'media');
	assert.equal(
		new URL(observed[1].url).searchParams.get('token'),
		'download-token',
	);
	assert.equal(observed[1].headers, undefined);
	observed.length = 0;
	t.mock.method(globalThis, 'fetch', async () => {
		observed.push({});
		return Response.json(
			{ error: { message: 'Permission denied' } },
			{ status: 403 },
		);
	});
	await assert.rejects(
		api.readQr(
			'qr-denied',
			{ uid: 'parent', idToken: 'id-token' },
			{
				qrcode: 'ABCD2345',
				qrCodeStoragePath: 'registrations/parent/qr.png',
			},
		),
		(error) => error.code === 'Permission denied',
	);
	assert.equal(observed.length, 1);
});

test('on-site check-ins use a fresh submission ID and send only family details', () => {
	const account = {
		id: 'family', firstName: 'LoadQA', lastName: 'Fixture',
		emailAddress: 'family@example.invalid', zipCode: '80202',
		password: crypto.randomUUID(),
	};
	const submit = () => onsiteFixture(2026, 'run', 'slot', account);
	const { mutationId, children, ...family } = submit();
	assert.match(mutationId, /^[A-Za-z0-9_-]{8,128}$/);
	assert.notEqual(submit().mutationId, mutationId);
	assert.deepEqual(family, {
		uid: 'run-family', firstName: 'LoadQA', lastName: 'Fixture',
		emailAddress: account.emailAddress, zipCode: '80202',
		qrcode: 'onsite', dateTimeSlot: { id: 'slot' },
	});
	assert.deepEqual(children.map(child => child.dateOfBirth), ['2025-01-15', '2022-01-15', '2019-01-15']);
});

test('edited check-ins send date-only births without changing the source or a later scan', () => {
	const original = { uid: 'family', children: [{ firstName: 'Before', dateOfBirth: { seconds: 1 } }] };
	const edited = checkInFixture(2026, original, true);
	const plain = checkInFixture(2026, original);
	assert.equal(edited.children[0].firstName, 'Edited');
	assert.equal(edited.children[0].dateOfBirth, '2025-01-15');
	assert.equal(plain.children[0].firstName, 'Child0');
	assert.equal(original.children[0].firstName, 'Before');
	assert.deepEqual(edited.children.slice(1), plain.children.slice(1));
});
