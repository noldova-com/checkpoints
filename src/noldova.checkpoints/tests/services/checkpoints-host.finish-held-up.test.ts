/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import { DeleteFolderOutcome, DeleteFolderResult, FinishRestoreOutcome, FinishRestoreResult, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { StoreObjectMissingException } from "../../src/exceptions/store-object-missing.exception.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreApplier } from "../../src/services/restore-applier.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestoreLeftovers } from "../../src/services/restore-leftovers.ts";
import { RestorePaths } from "../../src/services/restore-paths.ts";
import { RestoreRollback } from "../../src/services/restore-rollback.ts";
import { SideLoader } from "../../src/services/side-loader.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

describe("CheckpointsHost, a stopped restore that can't end", () => {
  const holdUp = (t: TestContext): void => {
    t.mock.method(RestoreApplier.prototype, "applyAsync", async () => await Promise.reject(new FailureFixture("EBUSY: resource busy", "EBUSY")));
    t.mock.method(RestoreRollback.prototype, "rollBackAsync", async () => await Promise.resolve(["a.txt"]));
  };

  it("names each folder that may be the own one of a restore whose record it can't read, when the restore is given up, and deletes nothing while the folder can't be listed", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    const staging = await RestoreFolder.of(harness).stagingAsync();
    await writeFile(path.join(harness.store, "restore.json"), "not a record\n");
    await mkdir(path.join(harness.folder, ".~notes"));
    await writeFile(path.join(harness.folder, ".~0123456789abcdef"), "a file");
    const now = await harness.snapshotAsync();

    const listing = t.mock.method(RestoreLeftovers, "ownFoldersAsync", async () => await Promise.reject(new FailureFixture("EACCES: permission denied", "EACCES")));
    assert.deepEqual([await harness.deleteFolderAsync(true), existsSync(harness.store)], [new DeleteFolderResult(DeleteFolderOutcome.HeldUp), true]);

    listing.mock.restore();
    assert.deepEqual([await harness.deleteFolderAsync(true), existsSync(harness.store), await harness.snapshotAsync()], [new DeleteFolderResult(DeleteFolderOutcome.Deleted, [], [staging]), false, now]);
  });

  it("names the paths in the way, and gives the restore up only when asked, once what it had moved aside is out of its own folder", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    const aside = (await RestoreFolder.of(harness).scriptAsync()).steps.filter(u => !Object.isNull(u.aside)).map(u => u.path);
    holdUp(t);

    assert.deepEqual(await harness.finishRestoreAsync(), new FinishRestoreResult(FinishRestoreOutcome.HeldUp, ["a.txt"], []));
    assert.deepEqual([(await harness.deleteFolderAsync(false)).outcome, existsSync(harness.store)], [DeleteFolderOutcome.HeldUp, true]);
    const deleted = await harness.deleteFolderAsync(true);

    assert.deepEqual([deleted.outcome, existsSync(harness.store), deleted.notPutBack.map(u => u.folder)], [DeleteFolderOutcome.Deleted, false, ["Files not put back"]]);
    assert.deepEqual(harness.context.events.get("checkpoints.filesNotPutBack"), [{ identity: CheckpointsHarness.identity, notPutBack: deleted.notPutBack.map(u => u.toJson()) }]);
    const kept = deleted.notPutBack.flatMap(u => u.paths);
    assert.ok(kept.length > 0 && kept.every(u => aside.some(v => u === v || u.startsWith(`${v}/`))));
    for (const file of kept)
      assert.ok(existsSync(path.join(harness.folder, "Files not put back", file)), file);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("deletes nothing when what the restore had moved aside can't be moved out", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    holdUp(t);
    t.mock.method(RestoreLeftovers, "rescueAsync", async () => await Promise.reject(new FailureFixture("EBUSY: resource busy", "EBUSY")));
    const now = await harness.snapshotAsync();

    assert.deepEqual([(await harness.deleteFolderAsync(true)).outcome, existsSync(harness.store), await harness.snapshotAsync()], [DeleteFolderOutcome.HeldUp, true, now]);
  });

  it("answers CleanupHeldUp while only the restore's own folder can't go, and leaves that folder behind when the restore is given up", async t => {
    const { harness, prepared } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning));
    const staging = await RestoreFolder.of(harness).stagingAsync();
    t.mock.method(RestoreLeftovers, "removeOwnAsync", async () => await Promise.reject(new FailureFixture("EBUSY: resource busy", "EBUSY")));

    assert.deepEqual(await harness.finishRestoreAsync(), new FinishRestoreResult(FinishRestoreOutcome.CleanupHeldUp, [staging], []));
    const deleted = await harness.deleteFolderAsync(true);

    assert.deepEqual([deleted.outcome, deleted.notPutBack, existsSync(harness.store)], [DeleteFolderOutcome.Deleted, [], false]);
    assert.deepEqual(new Set((await harness.snapshotAsync()).map(([name]) => name.split("/")[0])), new Set([staging, ...prepared.saved.map(([name]) => name.split("/")[0])]));
  });

  // A stopped restore that can't be ended, which another program took a file from that it had moved aside.
  const loseAsideAsync = async (t: TestContext, relativePath: string = "i.txt"): Promise<StoppedRun> => {
    const stopped = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    await rm(await RestoreFolder.of(stopped.harness).asideOfAsync(relativePath));
    holdUp(t);
    return stopped;
  };
  const keptOf = (deleted: DeleteFolderResult): readonly string[] => deleted.notPutBack.flatMap(u => u.paths);

  it("writes a file that is gone from what the restore had moved aside anew from the checkpoint before it, and names it, when the restore is given up", async t => {
    const { harness } = await loseAsideAsync(t);

    const deleted = await harness.deleteFolderAsync(true);

    assert.deepEqual([deleted.outcome, keptOf(deleted).includes("i.txt"), await harness.fileTextAsync("Files not put back/i.txt")], [DeleteFolderOutcome.Deleted, true, "i"]);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("writes such a file anew too while the version the restore put in its place is still there", async t => {
    const { harness } = await loseAsideAsync(t, "a.txt");
    await harness.writeAsync("a.txt", "a");

    const deleted = await harness.deleteFolderAsync(true);

    assert.deepEqual([deleted.outcome, keptOf(deleted).includes("a.txt")], [DeleteFolderOutcome.Deleted, true]);
    assert.deepEqual([await harness.fileTextAsync("a.txt"), await harness.fileTextAsync("Files not put back/a.txt")], ["a", "a, changed"]);
  });

  it("writes no second one of a file that the rollback already made again at its place, unless a stop cut that one off", async t => {
    for (const [there, isKept] of [["i", false], ["", true]] as const) {
      const { harness } = await loseAsideAsync(t);
      await harness.writeAsync("i.txt", there);
      const made = RestorePaths.fileIdOf(await lstat(path.join(harness.folder, "i.txt"), { bigint: true }));
      const step = (await RestoreFolder.of(harness).scriptAsync()).steps.findIndex(u => u.path === "i.txt");
      await new RestoreJournal(path.join(harness.store, "restore.json")).appendAsync(JournalRecord.ofFile(JournalRecordType.Made, step, made));

      const deleted = await harness.deleteFolderAsync(true);

      assert.deepEqual([deleted.outcome, keptOf(deleted).includes("i.txt"), await harness.fileTextAsync("i.txt")], [DeleteFolderOutcome.Deleted, isKept, there]);
      t.mock.restoreAll();
    }
  });

  it("gives the restore up without a file the checkpoint before it can't give any more, and deletes nothing when writing it fails for another reason", async t => {
    const { harness } = await loseAsideAsync(t);
    const loading = t.mock.method(SideLoader.prototype, "loadCheckpointAsync", async () => await Promise.reject(new FailureFixture("ENOSPC: no space left on device", "ENOSPC")));
    assert.deepEqual([(await harness.deleteFolderAsync(true)).outcome, existsSync(harness.store)], [DeleteFolderOutcome.HeldUp, true]);

    loading.mock.mockImplementation(async () => await Promise.reject(new StoreObjectMissingException("0123")));
    const deleted = await harness.deleteFolderAsync(true);

    assert.deepEqual([deleted.outcome, keptOf(deleted).includes("i.txt"), keptOf(deleted).length > 0], [DeleteFolderOutcome.Deleted, false, true]);
  });

  it("lists no stopped restore while one is running", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const plan = await harness.planAsync(checkpoint);
    const seen: (readonly boolean[])[] = [];
    t.mock.method(RestoreApplier, "flushAsync", async () => void seen.push(await harness.stoppedAsync()));

    assert.deepEqual([(await harness.restoreAsync(plan)).outcome, seen], [RestoreOutcome.Restored, [[false]]]);
  });
});
