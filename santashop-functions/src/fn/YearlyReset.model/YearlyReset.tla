------------------------ MODULE YearlyReset ------------------------
EXTENDS Naturals                                              \* synth: ids and the free lock (0)
\* synth: Model serialized tasks after season and export approval. A worker may retry indefinitely.
\* synth: Age advances independently. Ordinary failures retain the handle or marker and release the lock.
\* synth: No liveness claim. Each collection, Auth and QR purge is abstracted into Delete.

CONSTANT N                                                    \* synth: maximum confirmed resets
Ids == 1..N                                                   \* synth: one index per operation
VARIABLES record, owner, expired, verified, worker, pc          \* synth: persistent state and single serial task
vars == <<record, owner, expired, verified, worker, pc>>        \* synth: state tuple
Terminal == {"done", "timeout", "cancelled"}                  \* synth: no more work on terminal redelivery

Init ==                                                       \* synth: before any owner confirmation
    /\ record = [i \in Ids |-> "new"] /\ owner = 0             \* synth: unused ids and no lock
    /\ verified = {} /\ expired = {}                           \* synth: no successful backup poll or elapsed hour
    /\ worker = 0 /\ pc = "idle"                               \* src: rateLimits: { maxConcurrentDispatches: 1, maxDispatchesPerSecond: 1 },

Confirm(i) ==                                                 \* synth: ownerOperations.ts, authorized launch transaction
    /\ owner = 0 /\ record[i] = "new"                         \* src: if ((await transaction.get(lockRef)).exists)
    /\ owner' = i                                             \* src: transaction.create(lockRef, { operationId: operationRef.id, createdAt: now });
    /\ record' = [record EXCEPT ![i] = "queued"]              \* src: status: 'queued', stage: 'queued', progress: {}, createdAt: now, updatedAt: now,
    /\ UNCHANGED <<expired, verified, worker, pc>>             \* synth: no task yet

Cancel(i) ==                                                  \* synth: initial enqueue failed or its response was lost
    /\ record[i] = "queued"                                   \* src: if (operation.status !== 'queued') return false;
    /\ record' = [record EXCEPT ![i] = "cancelled"]            \* src: tx.set(ref, { status: 'failed', stage: 'enqueue-failed', errorMessage, completedAt: now, updatedAt: now }, { merge: true });
    /\ owner' = IF owner = i THEN 0 ELSE owner                 \* src: await releaseOwnedLock(tx, operation.operation, id);
    /\ UNCHANGED <<expired, verified, worker, pc>>             \* synth: failure and conditional release are atomic

Dispatch(i) ==                                                \* synth: serial worker, any number of retries
    /\ pc = "idle" /\ record[i] # "new"                       \* src: const operation = await claimOwnerOperation(operationId);
    /\ IF record[i] \in Terminal THEN                         \* src: if (!operation) return;
          /\ owner' = IF owner = i THEN 0 ELSE owner          \* src: await releaseOwnedLock(tx, operation.operation, id);
          /\ UNCHANGED <<worker, pc, record>>                 \* synth: no work on terminal redelivery
       ELSE                                                   \* synth: contested claims abort and leave no writes
          /\ owner \in {0, i}                                 \* src: if (current.exists && current.data()?.['operationId'] !== id)
          /\ owner' = i /\ worker' = i                        \* src: if (!current.exists) tx.create(lock, { operationId: id, createdAt: new Date() });
          /\ record' = [record EXCEPT ![i] = IF @ = "queued" THEN "started" ELSE @] \* src: tx.set(ref, { status: 'running', stage: 'running', updatedAt: new Date() }, { merge: true });
          /\ pc' = IF record[i] = "marked" THEN "delete" ELSE "backup" \* src: if (operation.purgeStartedAt !== undefined) {
    /\ UNCHANGED <<expired, verified>>                         \* synth: claim never extends the backup budget

Age(i) ==                                                     \* synth: allow the hour to elapse at any await
    /\ record[i] # "new" /\ i \notin expired                  \* src: const createdAt = requireOperationDate(operation.createdAt, 'createdAt');
    /\ expired' = expired \cup {i}                             \* src: if (Date.now() - createdAt.getTime() >= BACKUP_WAIT_LIMIT_MS) {
    /\ UNCHANGED <<record, owner, verified, worker, pc>>       \* synth: expiration never resets

Pending ==                                                    \* synth: starting an export, or polling one still pending
    /\ pc = "backup" /\ worker \notin expired                 \* src: assertBackupWaitWithinLimit(operation);
    /\ pc' = "schedule"                                       \* src: await updateOperation(operationId, { backupOperationName: backup.name, stage: 'waiting-for-backup' });
    /\ record' = [record EXCEPT ![worker] = "waiting"]        \* src: await updateOperation(operationId, { status: 'backing-up', stage: 'waiting-for-backup' });
    /\ UNCHANGED <<expired, verified, owner, worker>>          \* synth: no completed backup

Defer ==                                                      \* src: if (deferred) {
    /\ pc = "schedule" /\ worker \notin expired               \* src: assertBackupWaitWithinLimit(operation);
    /\ pc' = "idle" /\ worker' = 0                            \* src: await operationQueue().enqueue({ operationId }, { scheduleDelaySeconds: 30 });
    /\ UNCHANGED <<record, owner, expired, verified>>          \* src: shouldReleaseLock = false;

Timeout ==                                                    \* synth: deadline at entry, after poll, or before enqueue
    /\ pc \in {"backup", "schedule"} /\ worker \in expired     \* src: const backupTimedOut = error instanceof BackupWaitExpiredError;
    /\ record' = [record EXCEPT ![worker] = "timeout"]        \* src: await failOperation(operationId, backupTimedOut ? 'backup-timeout' : 'failed', message);
    /\ pc' = "release"                                        \* src: if (!backupTimedOut) throw error;
    /\ UNCHANGED <<owner, expired, verified, worker>>          \* synth: terminal failure

Ready ==                                                      \* synth: successful getOperation response, done with no error
    /\ pc = "backup" /\ record[worker] = "waiting"            \* src: if (name) {
    /\ worker \notin expired                                  \* src: assertBackupWaitWithinLimit(operation);
    /\ verified' = verified \cup {worker}                      \* src: if (backup.done) return 'ready';
    /\ pc' = "persist"                                        \* src: if (backup !== 'ready') return backup;
    /\ UNCHANGED <<record, owner, expired, worker>>            \* synth: verification precedes durable marker

Persist ==                                                    \* synth: commit, possibly followed by lost acknowledgement
    /\ pc = "persist"                                         \* src: await updateOperation(operationId, {
    /\ record' = [record EXCEPT ![worker] = "marked"]         \* src: status: 'running', stage: 'purging-firestore', purgeStartedAt: new Date(),
    /\ pc' = "delete"                                         \* src: for (const collection of Object.values(RESET_COLLECTIONS)) {
    /\ UNCHANGED <<owner, expired, verified, worker>>          \* synth: first destructive effect is next

Delete ==                                                     \* synth: abstract one or more destructive effects as a single step
    /\ pc = "delete"                                          \* src: await db.recursiveDelete(db.collection(collection));
    /\ pc' = "finish"                                         \* src: await updateOperation(operationId, { stage: 'purging-registration-qrs', progress });
    /\ UNCHANGED <<record, owner, expired, verified, worker>>  \* synth: progress omitted, marker retained

Success(lostReply) ==                                         \* synth: the committed completion can lose its reply
    /\ pc = "finish"                                          \* src: const { exportPath, deferred, ...publicResult } = result;
    /\ record' = [record EXCEPT ![worker] = "done"]           \* src: status: 'succeeded',
    /\ pc' = IF lostReply THEN "completion-reply" ELSE "release" \* synth: catch may run after a committed success
    /\ UNCHANGED <<owner, expired, verified, worker>>          \* synth: completion does not itself delete the lock

Fail ==                                                       \* synth: ordinary RPC failure or lost response before completion
    /\ pc \in {"backup","schedule","persist","delete","finish"} \* src: } catch (error) {
    /\ pc' = "release"                                        \* src: if (!backupTimedOut) throw error;
    /\ UNCHANGED <<record, owner, expired, verified, worker>>  \* synth: failed is retryable, handle and purge marker survive

ReconcileCompletion ==                                        \* synth: a lost response goes through failure recording
    /\ pc = "completion-reply"                               \* src: if (!await failOperation(operationId, backupTimedOut ? 'backup-timeout' : 'failed', message)) return;
    /\ record' = IF record[worker] \in Terminal THEN record ELSE [record EXCEPT ![worker] = "marked"] \* src: if (isTerminal(operation)) return false;
    /\ pc' = "release"                                        \* synth: finally releases the matching lock
    /\ UNCHANGED <<owner, expired, verified, worker>>          \* synth: preserve the completed result

Release ==                                                    \* src: await releaseLock(operation.operation, operationId);
    /\ pc = "release"                                         \* src: if (shouldReleaseLock) {
    /\ owner' = IF owner = worker THEN 0 ELSE owner            \* src: if ((await tx.get(ref)).data()?.['operationId'] === id) await tx.delete(ref);
    /\ pc' = "idle" /\ worker' = 0                            \* synth: serial dispatch available again
    /\ UNCHANGED <<record, expired, verified>>                 \* synth: only the lock changes

Next ==                                                       \* synth: no fairness or constraints
    \/ \E i \in Ids : Confirm(i) \/ Cancel(i) \/ Dispatch(i) \/ Age(i)  \* synth: operator, task or clock
    \/ Pending \/ Defer \/ Timeout \/ Ready \/ Persist          \* synth: backup and marker
    \/ Delete \/ Fail \/ Release \/ ReconcileCompletion           \* synth: purge and cleanup
    \/ \E lostReply \in BOOLEAN : Success(lostReply)           \* synth: model both completion replies
Spec == Init /\ [][Next]_vars                                  \* synth: safety-only state machine
=====================================================================
