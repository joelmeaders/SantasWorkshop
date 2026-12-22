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
	const { name, point, state, sends, attempt, accepted, uncertain, recovered, expired, eventExpired } = JSON.parse(line);
	assert(typeof name === 'string' && typeof point === 'string');
	assert(states.includes(state) && Number.isSafeInteger(sends) && sends >= 0, point);
	assert(typeof eventExpired === 'boolean', point);
	const fields = { state: JSON.stringify(state), sends, eventExpired: eventExpired ? 'TRUE' : 'FALSE' };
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
	'expired-preparation-recovery': 'superseded preparation returned',
	'late-accepted-after-recovery': 'late acceptance persisted',
	'legacy-acceptance-timestamp': 'status repaired without sending',
};
for (const [name, lastPoint] of Object.entries(required)) assert.equal(cases.get(name)?.at(-1)?.point, lastPoint, name);

function replay(cwd, observations) {
	const clauses = observations.map(({ fields }, index) => {
		const matches = Object.entries(fields).map(([key, value]) => `/\\ ${key} = ${value}`).join(' ');
		return `    \\/ (/\\ step = ${index + 1} ${matches})`;
	});
	// The recorder places these observations immediately after the recovery call.
	// Require that transition directly, so an unobserved failure cannot authorize it.
	const recoverySteps = observations.flatMap(({ point }, index) => {
		if (point === 'acknowledged recovery reserved') return [[index, 'Recover(TRUE)']];
		if (point === 'aged preparation recovery reserved') return [[index, 'Recover(FALSE)']];
		return [];
	});
	const direct = recoverySteps.map(([index]) => index).join(', ');
	const advances = recoverySteps.map(([index, action]) => `    \\/ (step = ${index} /\\ ${action})`);
	writeFileSync(join(cwd, 'Replay.tla'), String.raw`----------------------- MODULE Replay -----------------------
EXTENDS RegistrationEmail
VARIABLE step

Observed ==
${clauses.join('\n')}

ReplayInit == Init /\ step = 1 /\ Observed
CanAdvance ==
    \/ (step \notin {${direct}} /\ UNCHANGED vars)
${advances.join('\n')}
Advance == step < ${observations.length} /\ CanAdvance /\ step' = step + 1 /\ Observed'
ReplayNext == (step \notin {${direct}} /\ Next /\ UNCHANGED step) \/ Advance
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
	const earlyRecovery = structuredClone(cases.get('expired-preparation-recovery'));
	for (const { fields } of earlyRecovery) fields.eventExpired = 'FALSE';
	assert(!replay(scratch, earlyRecovery), 'Replay accepted recovery of preparation before expiry.');
	console.log(`${cases.size} traces matched. An extra provider call and premature recovery were rejected.`);
} finally {
	rmSync(scratch, { recursive: true, force: true });
}
