/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";

import "@noldova/context.core";
import {
  DeleteFolderOutcome,
  DeleteFolderResult,
  FilesNotPutBack,
  FilesNotPutBackEvent,
  FinishRestoreOutcome,
  FinishRestoreResult
} from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

describe("CheckpointsHost, a stopped restore", { concurrency: true }, () => {
  it("answers NoRestore for a folder where none stopped", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);

    assert.deepEqual([await harness.finishRestoreAsync(), await harness.stoppedAsync()], [new FinishRestoreResult(FinishRestoreOutcome.NoRestore, [], []), [false]]);
  });

  it("lists that a restore stopped, finishes it on request, and lists none then", async t => {
    const { harness, prepared } = await StoppedRun.holdAsync(t, StopPoint.after(0));
    const before = await harness.stoppedAsync();

    const finished = await harness.finishRestoreAsync();

    assert.deepEqual([before, finished], [[true], new FinishRestoreResult(FinishRestoreOutcome.Restored, [], [])]);
    assert.deepEqual([await harness.stoppedAsync(), await harness.snapshotAsync()], [[false], prepared.saved]);
    assert.equal(harness.context.events.get("checkpoints.restored")?.length, 1);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("undoes on request a stopped restore that can't be finished", async t => {
    const { harness, now } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.RollingBack), "loseStageOnPlacing");

    assert.deepEqual(await harness.finishRestoreAsync(), new FinishRestoreResult(FinishRestoreOutcome.RolledBack, [], []));
    assert.deepEqual(await harness.snapshotAsync(), now);
  });

  it("names what it couldn't put back in its result and in the event", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "writeAsideOnCleaning");

    const finished = await harness.finishRestoreAsync();

    assert.deepEqual(finished, new FinishRestoreResult(FinishRestoreOutcome.Restored, [], [new FilesNotPutBack("Files not put back", ["a.txt"])]));
    assert.equal(harness.context.events.get("checkpoints.filesNotPutBack")?.length, 1);
  });

  it("tells a listener what it couldn't put back, holds nothing up while that one fails or is slow, and tells it again at the next call and to the next listener", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "writeAsideOnCleaning");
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

    const { outcome } = await harness.finishRestoreAsync();
    const whileSlow = [await harness.stoppedAsync(), (await harness.listAsync()).length > 0, calls.length, existsSync(note)];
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
    const { harness, prepared } = await StoppedRun.holdAsync(t, StopPoint.after(0));
    const moved = `${harness.folder}-moved`;
    await rename(harness.folder, moved);
    assert.deepEqual([await harness.finishRestoreAsync(), existsSync(harness.folder)], [new FinishRestoreResult(FinishRestoreOutcome.FolderMissing, [], []), false]);

    await mkdir(harness.folder);
    assert.deepEqual([await harness.finishRestoreAsync(), await readdir(harness.folder)], [new FinishRestoreResult(FinishRestoreOutcome.OtherFolder, [], []), []]);

    await rename(harness.folder, `${harness.folder}-other`);
    await rename(moved, harness.folder);
    assert.deepEqual([(await harness.finishRestoreAsync()).outcome, await harness.snapshotAsync()], [FinishRestoreOutcome.Restored, prepared.saved]);
  });

  it("answers RecordUnreadable for a record it can't read, lists the restore as stopped, and deletes the checkpoints only when it is given up", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    await writeFile(path.join(harness.store, "restore.json"), "not a record\n");
    const now = await harness.snapshotAsync();

    assert.deepEqual([await harness.finishRestoreAsync(), await harness.stoppedAsync()], [new FinishRestoreResult(FinishRestoreOutcome.RecordUnreadable, [], []), [true]]);
    assert.deepEqual([(await harness.deleteFolderAsync(false)).outcome, existsSync(harness.store)], [DeleteFolderOutcome.HeldUp, true]);
    assert.deepEqual([(await harness.deleteFolderAsync(true)).outcome, existsSync(harness.store), await harness.snapshotAsync()], [DeleteFolderOutcome.Deleted, false, now]);
  });

  it("names no folder left when the restored one is gone too", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    await writeFile(path.join(harness.store, "restore.json"), "not a record\n");
    await rename(harness.folder, `${harness.folder}-moved`);

    assert.deepEqual([await harness.deleteFolderAsync(true), existsSync(harness.store)], [new DeleteFolderResult(DeleteFolderOutcome.Deleted), false]);
  });

  it("deletes the checkpoints of a folder that is gone, or has another in its place, when the restore is given up, and touches neither", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.after(0));
    await rename(harness.folder, `${harness.folder}-moved`);
    await mkdir(harness.folder);

    assert.deepEqual([(await harness.deleteFolderAsync(false)).outcome, (await harness.deleteFolderAsync(true)).outcome], [DeleteFolderOutcome.HeldUp, DeleteFolderOutcome.Deleted]);
    assert.deepEqual([existsSync(harness.store), await readdir(harness.folder)], [false, []]);
  });

  it("finishes a stopped restore rather than give it up when it can, and names what it couldn't put back", async t => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "writeAsideOnCleaning");

    const deleted = await harness.deleteFolderAsync(true);

    assert.deepEqual([deleted.outcome, deleted.notPutBack], [DeleteFolderOutcome.Deleted, [new FilesNotPutBack("Files not put back", ["a.txt"])]]);
  });

  it("lists a restore that stopped before it began to change the folder too, and removes what it staged on request", async t => {
    const { harness, now } = await StoppedRun.holdAsync(t, StopPoint.before(0));

    assert.deepEqual(await harness.stoppedAsync(), [true]);
    assert.deepEqual(await harness.finishRestoreAsync(), new FinishRestoreResult(FinishRestoreOutcome.RolledBack, [], []));
    assert.deepEqual([await harness.stoppedAsync(), await harness.snapshotAsync()], [[false], now]);
  });

  it("lists the storage without changing the record of a restore whose last line a stop cut off", async t => {
    const { harness, prepared } = await StoppedRun.holdAsync(t, StopPoint.after(0));
    const journal = path.join(harness.store, "restore.json");
    await appendFile(journal, "{\"record\":{\"type\":\"Asi");
    const stopped = await readFile(journal, "utf8");

    assert.deepEqual([await harness.stoppedAsync(), await readFile(journal, "utf8")], [[true], stopped]);
    assert.deepEqual([(await harness.finishRestoreAsync()).outcome, await harness.snapshotAsync()], [FinishRestoreOutcome.Restored, prepared.saved]);
  });

  const giveUpWithoutIndexAsync = async (t: TestContext, loseAsync: (harness: CheckpointsHarness, index: string) => Promise<void>): Promise<void> => {
    const { harness } = await StoppedRun.holdAsync(t, StopPoint.afterFirst(JournalRecordType.Created));
    await loseAsync(harness, path.join(harness.store, "index"));
    const stopped = await harness.snapshotAsync();

    assert.deepEqual([await harness.finishRestoreAsync(), await harness.snapshotAsync()], [new FinishRestoreResult(FinishRestoreOutcome.RecordUnreadable, [], []), stopped]);
    const deleted = await harness.deleteFolderAsync(true);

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
});
