import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [input] = process.argv.slice(2);
if (!input) throw new Error('Pass the observation file from the registration email emulator tests.');

const cases = new Map();
const states = ['queued', 'preparing', 'sending', 'accepted', 'sent', 'failed', 'superseded', 'deleted'];
for (const line of readFileSync(input, 'utf8').trim().split(/\r?\n/)) {
	const { name, point, state, sends, attempt, accepted, uncertain, recovered, expired } = JSON.parse(line);
	assert(typeof name === 'string' && typeof point === 'string');
	assert(states.includes(state) && Number.isSafeInteger(sends) && sends >= 0, point);
	const fields = { state: JSON.stringify(state), sends };
	if (state !== 'deleted') {
		assert(Number.isSafeInteger(attempt) && attempt >= 0, point);
		fields.attempt = attempt;
		for (const [key, value] of Object.entries({ accepted, uncertain, recovered })) {
			assert(typeof value === 'boolean', point);
			fields[key] = value ? 'TRUE' : 'FALSE';
		}
		if (expired !== undefined) {
			assert(typeof expired === 'boolean' && state === 'preparing', point);
			fields.expired = expired ? 'TRUE' : 'FALSE';
		}
	}
	if (!cases.has(name)) cases.set(name, []);
	cases.get(name).push({ point, fields });
}

const required = {
	'status-acknowledgement-lost': 'same event redelivered',
	'receipt-acknowledgement-lost': 'same event redelivered',
	'ambiguous-number-408': 'acknowledged recovery reserved',
	'ambiguous-string-408': 'acknowledged recovery reserved',
	'ambiguous-number-400.5': 'acknowledged recovery reserved',
	'deleted-during-send': 'same event redelivered',
	'preparation-retry': 'same event completed',
	'preparation-takeover': 'superseded preparation returned',
};
for (const [name, lastPoint] of Object.entries(required)) assert.equal(cases.get(name)?.at(-1)?.point, lastPoint, name);

function replay(cwd, observations) {
	const clauses = observations.map(({ fields }, index) => {
		const matches = Object.entries(fields).map(([key, value]) => `/\\ ${key} = ${value}`).join(' ');
		return `    \\/ (/\\ step = ${index + 1} ${matches})`;
	});
	writeFileSync(join(cwd, 'Replay.tla'), String.raw`----------------------- MODULE Replay -----------------------
EXTENDS RegistrationEmail
VARIABLE step

Observed ==
${clauses.join('\n')}

ReplayInit == Init /\ step = 1 /\ Observed
Advance == step < ${observations.length} /\ UNCHANGED vars /\ step' = step + 1 /\ Observed'
ReplayNext == (Next /\ UNCHANGED step) \/ Advance
Unfinished == step < ${observations.length}
==============================================================
`);
	writeFileSync(join(cwd, 'Replay.cfg'), [
		'CONSTANT MaxAttempts = 3', 'INIT ReplayInit', 'NEXT ReplayNext',
		'CHECK_DEADLOCK FALSE', 'INVARIANT Unfinished', '',
	].join('\n'));
	const result = spawnSync('pdd-kit', ['tool', 'tla', 'tlc', 'Replay.tla', '-workers', '1'], {
		cwd, encoding: 'utf8',
	});
	if (result.error) throw result.error;
	if (result.status === 1 && /^COUNTEREXAMPLE: invariant Unfinished\b/m.test(result.stdout)) return true;
	if (result.status === 0 && /^PASS:/m.test(result.stdout)) return false;
	throw new Error(result.stdout + result.stderr);
}

const scratch = mkdtempSync(join(tmpdir(), 'registration-email-replay-'));
try {
	copyFileSync(new URL('../RegistrationEmail.tla', import.meta.url), join(scratch, 'RegistrationEmail.tla'));
	for (const [name, observations] of cases) {
		assert(observations.length >= 2 && observations[0].fields.state === '"queued"', name);
		assert(replay(scratch, observations), `No model path matches ${name}`);
		console.log(`${name}: replayed ${observations.length} observations`);
	}
	const corrupted = structuredClone(cases.get('preparation-takeover'));
	assert(corrupted, 'The preparation takeover trace is required for the replay check.');
	corrupted.at(-1).fields.sends = 2;
	assert(!replay(scratch, corrupted), 'Replay accepted a superseded preparation calling the provider twice.');
	console.log(`${cases.size} traces matched. The added provider call was rejected.`);
} finally {
	rmSync(scratch, { recursive: true, force: true });
}
