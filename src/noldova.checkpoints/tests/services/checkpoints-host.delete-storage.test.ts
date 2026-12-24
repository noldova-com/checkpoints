/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import { CaptureOutcome, CaptureRequest, DeleteFolderOutcome, DeleteStorageRequest, FolderReference, type DeleteFolderResult } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

describe("CheckpointsHost's delete by identity", { concurrency: true }, () => {
  const deleteAsync = async (harness: CheckpointsHarness): Promise<DeleteFolderResult> => await harness.service.deleteStorageAsync(new DeleteStorageRequest(CheckpointsHarness.identity));

  it("deletes the checkpoints of the identity alone, changes nothing in the folder, and the folder's next capture starts a new store", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync("1");
    await harness.service.captureAsync(new CaptureRequest(new FolderReference("other", harness.folder), null));
    const now = await harness.snapshotAsync();

    const deleted = await deleteAsync(harness);

    assert.deepEqual([deleted.outcome, existsSync(harness.store), await harness.snapshotAsync()], [DeleteFolderOutcome.Deleted, false, now]);
    assert.deepEqual((await harness.service.storageAsync()).folders.map(u => u.identity), ["other"]);
    const next = await harness.checkpointAsync("2");
    assert.deepEqual((await harness.listAsync()).map(u => u.id), [next.id]);
  });

  it("deletes the checkpoints of a folder that is gone and whose path the store no longer tells", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    await rm(harness.folder, { recursive: true });
    await writeFile(path.join(harness.store, "folder.json"), "not a path");
    assert.deepEqual((await harness.service.storageAsync()).folders.map(u => u.path), [null]);

    const deleted = await deleteAsync(harness);

    assert.deepEqual([deleted.outcome, (await harness.service.storageAsync()).folders, existsSync(harness.folder)], [DeleteFolderOutcome.Deleted, [], false]);
  });

  it("answers Deleted for an identity that has no checkpoints", async t => {
    const harness = await CheckpointsHarness.startAsync(t);

    assert.equal((await deleteAsync(harness)).outcome, DeleteFolderOutcome.Deleted);
  });

  it("waits for a capture running on the folder, then deletes the store with that capture's checkpoint", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");

    const [captured, deleted] = await Promise.all([harness.captureAsync(null), deleteAsync(harness)]);

    assert.deepEqual([captured.outcome, deleted.outcome, existsSync(harness.store)], [CaptureOutcome.Captured, DeleteFolderOutcome.Deleted, false]);
  });

  it("answers HeldUp for a restore interrupted once it was applying, and changes neither the folder nor the store, which still finishes it", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.after(0));
    const now = await harness.snapshotAsync();

    const deleted = await deleteAsync(harness);

    assert.deepEqual([deleted.outcome, await harness.snapshotAsync()], [DeleteFolderOutcome.HeldUp, now]);
    await harness.listAsync();
    assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
  });

  it("answers HeldUp while the store's record of a restore can't be read", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    await writeFile(path.join(harness.store, "restore.json"), "not a record\n");

    assert.deepEqual([(await deleteAsync(harness)).outcome, existsSync(harness.store)], [DeleteFolderOutcome.HeldUp, true]);
  });

  it("deletes the checkpoints after a restore interrupted before it was applying, and changes nothing in the folder", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.before(0));
    const now = await harness.snapshotAsync();
    assert.ok(existsSync(path.join(harness.store, "restore.json")));

    const deleted = await deleteAsync(harness);

    assert.deepEqual([deleted.outcome, existsSync(harness.store), await harness.snapshotAsync()], [DeleteFolderOutcome.Deleted, false, now]);
  });
});
