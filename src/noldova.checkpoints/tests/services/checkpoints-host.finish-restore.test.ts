/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import {
  DeleteFolderOutcome,
  DeleteFolderRequest,
  FilesNotPutBack,
  FinishRestoreOutcome,
  FinishRestoreRequest,
  FinishRestoreResult,
  RestoreOutcome,
  type DeleteFolderResult,
  type StorageList
} from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { RestoreApplier } from "../../src/services/restore-applier.ts";
import { RestoreLeftovers } from "../../src/services/restore-leftovers.ts";
import { RestoreRollback } from "../../src/services/restore-rollback.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

describe("CheckpointsHost, a stopped restore", () => {
  const finishAsync = async (harness: CheckpointsHarness): Promise<FinishRestoreResult> => await harness.service.finishRestoreAsync(new FinishRestoreRequest(harness.reference));
  const deleteAsync = async (harness: CheckpointsHarness, givesUp: boolean): Promise<DeleteFolderResult> =>
    await harness.service.deleteFolderAsync(new DeleteFolderRequest(harness.reference, givesUp));
  const stoppedOf = (storage: StorageList): readonly boolean[] => storage.folders.map(t => t.isRestoreStopped);
  const holdUp = (t: TestContext): void => {
    t.mock.method(RestoreApplier.prototype, "applyAsync", async () => await Promise.reject(new FailureFixture("EBUSY: resource busy", "EBUSY")));
    t.mock.method(RestoreRollback.prototype, "rollBackAsync", async () => await Promise.resolve(["a.txt"]));
  };

  it("answers NoRestore for a folder where none stopped", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);

    assert.deepEqual([await finishAsync(harness), stoppedOf(await harness.service.storageAsync())], [new FinishRestoreResult(FinishRestoreOutcome.NoRestore, [], []), [false]]);
  });

  it("lists that a restore stopped, finishes it on request, and lists none then", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.after(0));
    const before = stoppedOf(await harness.service.storageAsync());

    const finished = await finishAsync(harness);

    assert.deepEqual([before, finished], [[true], new FinishRestoreResult(FinishRestoreOutcome.Restored, [], [])]);
    assert.deepEqual([stoppedOf(await harness.service.storageAsync()), await harness.snapshotAsync()], [[false], prepared.saved]);
    assert.equal(harness.context.events.get("checkpoints.restored")?.length, 1);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("undoes on request a stopped restore that can't be finished", async t => {
    const { harness, now } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.RollingBack), "loseStageOnPlacing");

    assert.deepEqual(await finishAsync(harness), new FinishRestoreResult(FinishRestoreOutcome.RolledBack, [], []));
    assert.deepEqual(await harness.snapshotAsync(), now);
  });

  it("names what it couldn't put back in its result and in the event", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "writeAsideOnCleaning");

    const finished = await finishAsync(harness);

    assert.deepEqual(finished, new FinishRestoreResult(FinishRestoreOutcome.Restored, [], [new FilesNotPutBack("Files not put back", ["a.txt"])]));
    assert.equal(harness.context.events.get("checkpoints.filesNotPutBack")?.length, 1);
  });

  it("tells a folder that is gone from another one at its path, and changes neither", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.after(0));
    const moved = `${harness.folder}-moved`;
    await rename(harness.folder, moved);
    assert.deepEqual([await finishAsync(harness), existsSync(harness.folder)], [new FinishRestoreResult(FinishRestoreOutcome.FolderMissing, [], []), false]);

    await mkdir(harness.folder);
    assert.deepEqual([await finishAsync(harness), await readdir(harness.folder)], [new FinishRestoreResult(FinishRestoreOutcome.OtherFolder, [], []), []]);

    await rename(harness.folder, `${harness.folder}-other`);
    await rename(moved, harness.folder);
    assert.deepEqual([(await finishAsync(harness)).outcome, await harness.snapshotAsync()], [FinishRestoreOutcome.Restored, prepared.saved]);
  });

  it("answers RecordUnreadable for a record it can't read, lists the restore as stopped, and deletes the checkpoints only when it is given up", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    await writeFile(path.join(harness.store, "restore.json"), "not a record\n");
    const now = await harness.snapshotAsync();

    assert.deepEqual([await finishAsync(harness), stoppedOf(await harness.service.storageAsync())], [new FinishRestoreResult(FinishRestoreOutcome.RecordUnreadable, [], []), [true]]);
    assert.deepEqual([(await deleteAsync(harness, false)).outcome, existsSync(harness.store)], [DeleteFolderOutcome.HeldUp, true]);
    assert.deepEqual([(await deleteAsync(harness, true)).outcome, existsSync(harness.store), await harness.snapshotAsync()], [DeleteFolderOutcome.Deleted, false, now]);
  });

  it("names the paths in the way, and gives the restore up only when asked, once what it had moved aside is out of its own folder", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    const aside = (await RestoreFolder.of(harness).scriptAsync()).steps.filter(u => !Object.isNull(u.aside)).map(u => u.path);
    holdUp(t);

    assert.deepEqual(await finishAsync(harness), new FinishRestoreResult(FinishRestoreOutcome.HeldUp, ["a.txt"], []));
    assert.deepEqual([(await deleteAsync(harness, false)).outcome, existsSync(harness.store)], [DeleteFolderOutcome.HeldUp, true]);
    const deleted = await deleteAsync(harness, true);

    assert.deepEqual([deleted.outcome, existsSync(harness.store), deleted.notPutBack.map(u => u.folder)], [DeleteFolderOutcome.Deleted, false, ["Files not put back"]]);
    assert.deepEqual(harness.context.events.get("checkpoints.filesNotPutBack"), [{ identity: CheckpointsHarness.identity, notPutBack: deleted.notPutBack.map(u => u.toJson()) }]);
    const kept = deleted.notPutBack.flatMap(u => u.paths);
    assert.ok(kept.length > 0 && kept.every(u => aside.some(v => u === v || u.startsWith(`${v}/`))));
    for (const file of kept)
      assert.ok(existsSync(path.join(harness.folder, "Files not put back", file)), file);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("deletes nothing when what the restore had moved aside can't be moved out", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    holdUp(t);
    t.mock.method(RestoreLeftovers, "rescueAsync", async () => await Promise.reject(new FailureFixture("EBUSY: resource busy", "EBUSY")));
    const now = await harness.snapshotAsync();

    assert.deepEqual([(await deleteAsync(harness, true)).outcome, existsSync(harness.store), await harness.snapshotAsync()], [DeleteFolderOutcome.HeldUp, true, now]);
  });

  it("answers CleanupHeldUp while only the restore's own folder can't go, and leaves that folder behind when the restore is given up", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning));
    const staging = await RestoreFolder.of(harness).stagingAsync();
    t.mock.method(RestoreLeftovers, "removeOwnAsync", async () => await Promise.reject(new FailureFixture("EBUSY: resource busy", "EBUSY")));

    assert.deepEqual(await finishAsync(harness), new FinishRestoreResult(FinishRestoreOutcome.CleanupHeldUp, [staging], []));
    const deleted = await deleteAsync(harness, true);

    assert.deepEqual([deleted.outcome, deleted.notPutBack, existsSync(harness.store)], [DeleteFolderOutcome.Deleted, [], false]);
    assert.deepEqual(new Set((await harness.snapshotAsync()).map(([name]) => name.split("/")[0])), new Set([staging, ...prepared.saved.map(([name]) => name.split("/")[0])]));
  });

  it("deletes the checkpoints of a folder that is gone, or has another in its place, when the restore is given up, and touches neither", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.after(0));
    await rename(harness.folder, `${harness.folder}-moved`);
    await mkdir(harness.folder);

    assert.deepEqual([(await deleteAsync(harness, false)).outcome, (await deleteAsync(harness, true)).outcome], [DeleteFolderOutcome.HeldUp, DeleteFolderOutcome.Deleted]);
    assert.deepEqual([existsSync(harness.store), await readdir(harness.folder)], [false, []]);
  });

  it("finishes a stopped restore rather than give it up when it can, and names what it couldn't put back", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "writeAsideOnCleaning");

    const deleted = await deleteAsync(harness, true);

    assert.deepEqual([deleted.outcome, deleted.notPutBack], [DeleteFolderOutcome.Deleted, [new FilesNotPutBack("Files not put back", ["a.txt"])]]);
  });

  it("lists no stopped restore while one is running", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const plan = await harness.planAsync(checkpoint);
    const seen: (readonly boolean[])[] = [];
    t.mock.method(RestoreApplier, "flushAsync", async () => void seen.push(stoppedOf(await harness.service.storageAsync())));

    assert.deepEqual([(await harness.restoreAsync(plan)).outcome, seen], [RestoreOutcome.Restored, [[false]]]);
  });
});
