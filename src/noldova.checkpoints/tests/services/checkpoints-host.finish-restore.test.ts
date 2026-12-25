/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { appendFile, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";

import "@noldova/context.core";
import {
  DeleteFolderOutcome,
  DeleteFolderRequest,
  DeleteFolderResult,
  FilesNotPutBack,
  FilesNotPutBackEvent,
  FinishRestoreOutcome,
  FinishRestoreRequest,
  FinishRestoreResult,
  RestoreOutcome,
  type StorageList
} from "@noldova/checkpoints.protocol";

import { StoreObjectMissingException } from "../../src/exceptions/store-object-missing.exception.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreApplier } from "../../src/services/restore-applier.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestoreLeftovers } from "../../src/services/restore-leftovers.ts";
import { RestorePaths } from "../../src/services/restore-paths.ts";
import { RestoreRollback } from "../../src/services/restore-rollback.ts";
import { SideLoader } from "../../src/services/side-loader.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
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

  it("tells a listener what it couldn't put back, holds nothing up while that one fails or is slow, and tells it again at the next call and to the next listener", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "writeAsideOnCleaning");
    const kept = new FilesNotPutBackEvent(CheckpointsHarness.identity, [new FilesNotPutBack("Files not put back", ["a.txt"])]);
    const note = path.join(harness.context.moduleFolder, "not-put-back", `${CheckpointsHarness.identity}.json`);
    const { promise: failed, reject: fail } = Promise.withResolvers<void>();
    const calls: FilesNotPutBackEvent[] = [];
    const { promise: again, resolve: heard } = Promise.withResolvers<FilesNotPutBackEvent>();
    const release = harness.service.onFilesNotPutBack(async event => {
      calls.push(event);
      if (calls.length === 1)
        await failed;
      heard(event);
      await Promise.reject(new FailureFixture("SQLITE_FULL: disk full", "SQLITE_FULL"));
    });

    const { outcome } = await finishAsync(harness);
    const whileSlow = [stoppedOf(await harness.service.storageAsync()), (await harness.listAsync()).length > 0, calls.length, existsSync(note)];
    fail(new FailureFixture("SQLITE_BUSY: locked", "SQLITE_BUSY"));
    await setImmediate();
    await harness.listAsync();
    const second = await again;
    await setImmediate();
    release();
    const { promise: taken, resolve: take } = Promise.withResolvers<FilesNotPutBackEvent>();
    harness.service.onFilesNotPutBack(take);
    const third = await taken;
    while (existsSync(note))
      await setImmediate();

    assert.deepEqual([outcome, whileSlow], [FinishRestoreOutcome.Restored, [[false], true, 1, true]]);
    assert.deepEqual([calls, second, third], [[kept, kept], kept, kept]);
    assert.deepEqual(CheckpointsContext.messagesOf(harness.context.log).filter(u => u.includes("a listener for them failed")).map(u => u.split(": ").slice(1).join(": ")),
      ["SQLITE_BUSY: locked", "SQLITE_FULL: disk full"]);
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

  it("names each folder that may be the own one of a restore whose record it can't read, when the restore is given up, and deletes nothing while the folder can't be listed", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    const staging = await RestoreFolder.of(harness).stagingAsync();
    await writeFile(path.join(harness.store, "restore.json"), "not a record\n");
    await mkdir(path.join(harness.folder, ".~notes"));
    await writeFile(path.join(harness.folder, ".~0123456789abcdef"), "a file");
    const now = await harness.snapshotAsync();

    const listing = t.mock.method(RestoreLeftovers, "ownFoldersAsync", async () => await Promise.reject(new FailureFixture("EACCES: permission denied", "EACCES")));
    assert.deepEqual([await deleteAsync(harness, true), existsSync(harness.store)], [new DeleteFolderResult(DeleteFolderOutcome.HeldUp), true]);

    listing.mock.restore();
    assert.deepEqual([await deleteAsync(harness, true), existsSync(harness.store), await harness.snapshotAsync()], [new DeleteFolderResult(DeleteFolderOutcome.Deleted, [], [staging]), false, now]);
  });

  it("names no folder left when the restored one is gone too", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    await writeFile(path.join(harness.store, "restore.json"), "not a record\n");
    await rename(harness.folder, `${harness.folder}-moved`);

    assert.deepEqual([await deleteAsync(harness, true), existsSync(harness.store)], [new DeleteFolderResult(DeleteFolderOutcome.Deleted), false]);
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

  it("lists a restore that stopped before it began to change the folder too, and removes what it staged on request", async t => {
    const { harness, now } = await StoppedRun.stopAsync(t, StopPoint.before(0));

    assert.deepEqual(stoppedOf(await harness.service.storageAsync()), [true]);
    assert.deepEqual(await finishAsync(harness), new FinishRestoreResult(FinishRestoreOutcome.RolledBack, [], []));
    assert.deepEqual([stoppedOf(await harness.service.storageAsync()), await harness.snapshotAsync()], [[false], now]);
  });

  it("lists the storage without changing the record of a restore whose last line a stop cut off", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.after(0));
    const journal = path.join(harness.store, "restore.json");
    await appendFile(journal, "{\"record\":{\"type\":\"Asi");
    const stopped = await readFile(journal, "utf8");

    assert.deepEqual([stoppedOf(await harness.service.storageAsync()), await readFile(journal, "utf8")], [[true], stopped]);
    assert.deepEqual([(await finishAsync(harness)).outcome, await harness.snapshotAsync()], [FinishRestoreOutcome.Restored, prepared.saved]);
  });

  const giveUpWithoutIndexAsync = async (t: TestContext, loseAsync: (harness: CheckpointsHarness, index: string) => Promise<void>): Promise<void> => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    await loseAsync(harness, path.join(harness.store, "index"));
    const stopped = await harness.snapshotAsync();

    assert.deepEqual([await finishAsync(harness), await harness.snapshotAsync()], [new FinishRestoreResult(FinishRestoreOutcome.RecordUnreadable, [], []), stopped]);
    const deleted = await deleteAsync(harness, true);

    assert.deepEqual([deleted.outcome, existsSync(harness.store), deleted.notPutBack.map(u => u.folder)], [DeleteFolderOutcome.Deleted, false, ["Files not put back"]]);
    await RestoreFolder.of(harness).assertCleanAsync();
  };

  it("answers RecordUnreadable while the store's index is gone or damaged, and gives the restore up all the same, on a drive with another number too", async t => {
    await giveUpWithoutIndexAsync(t, async (_, index) => await rm(index));
    await giveUpWithoutIndexAsync(t, async (_, index) => await writeFile(index, "not an index"));
    await giveUpWithoutIndexAsync(t, async (harness, index) => {
      await RestoreFolder.of(harness).renumberAsync();
      await writeFile(index, "not an index");
    });
  });

  // A stopped restore that can't be ended, which another program took a file from that it had moved aside.
  const loseAsideAsync = async (t: TestContext, relativePath: string = "i.txt"): Promise<StoppedRun> => {
    const stopped = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    await rm(await RestoreFolder.of(stopped.harness).asideOfAsync(relativePath));
    holdUp(t);
    return stopped;
  };
  const keptOf = (deleted: DeleteFolderResult): readonly string[] => deleted.notPutBack.flatMap(u => u.paths);

  it("writes a file that is gone from what the restore had moved aside anew from the checkpoint before it, and names it, when the restore is given up", async t => {
    const { harness } = await loseAsideAsync(t);

    const deleted = await deleteAsync(harness, true);

    assert.deepEqual([deleted.outcome, keptOf(deleted).includes("i.txt"), await harness.fileTextAsync("Files not put back/i.txt")], [DeleteFolderOutcome.Deleted, true, "i"]);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("writes such a file anew too while the version the restore put in its place is still there", async t => {
    const { harness } = await loseAsideAsync(t, "a.txt");
    await harness.writeAsync("a.txt", "a");

    const deleted = await deleteAsync(harness, true);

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

      const deleted = await deleteAsync(harness, true);

      assert.deepEqual([deleted.outcome, keptOf(deleted).includes("i.txt"), await harness.fileTextAsync("i.txt")], [DeleteFolderOutcome.Deleted, isKept, there]);
      t.mock.restoreAll();
    }
  });

  it("gives the restore up without a file the checkpoint before it can't give any more, and deletes nothing when writing it fails for another reason", async t => {
    const { harness } = await loseAsideAsync(t);
    const loading = t.mock.method(SideLoader.prototype, "loadCheckpointAsync", async () => await Promise.reject(new FailureFixture("ENOSPC: no space left on device", "ENOSPC")));
    assert.deepEqual([(await deleteAsync(harness, true)).outcome, existsSync(harness.store)], [DeleteFolderOutcome.HeldUp, true]);

    loading.mock.mockImplementation(async () => await Promise.reject(new StoreObjectMissingException("0123")));
    const deleted = await deleteAsync(harness, true);

    assert.deepEqual([deleted.outcome, keptOf(deleted).includes("i.txt"), keptOf(deleted).length > 0], [DeleteFolderOutcome.Deleted, false, true]);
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
