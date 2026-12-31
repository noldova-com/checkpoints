/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import {
  CaptureOutcome, CaptureRequest, type CaptureResult, CompareRequest, DeleteFolderRequest, DiffTarget, FolderReference, ListRequest, PreviewRequest, ReadOutcome, ReadRequest
} from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { DiskFiles } from "../../src/services/disk-files.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRestore } from "../fixtures/stopped-restore.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

describe("CheckpointsHost while the system can't tell which folder a path leads to", () => {
  const failure = Object.assign(new Error("EIO: i/o error, realpath"), { code: "EIO" });
  // Fails the next lookups of a folder, and leaves everything else that reads it alone.
  const failLookups = (t: TestContext, folder: string, count: number): (() => number) => {
    let failed = 0;
    const { realpath } = DiskFiles.promises;
    t.mock.method(DiskFiles.promises, "realpath", async (location: string) => {
      if (location !== folder || failed === count)
        return await realpath(location);
      failed++;
      throw failure;
    });
    return () => failed;
  };

  it("makes no checkpoint while the folder can't be looked up, though it can be read a moment later, and a whole one after that", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
    const reference = new FolderReference("project-2", harness.folder);
    const captureAsync = async (): Promise<CaptureResult> => await harness.service.captureAsync(new CaptureRequest(reference, null));
    const now = await harness.snapshotAsync();
    assert.equal(await harness.fileTextAsync("a.txt"), null);
    const countFailed = failLookups(t, harness.folder, 2);

    await assert.rejects(captureAsync(), failure);
    await assert.rejects(captureAsync(), failure);

    assert.deepEqual([countFailed(), await harness.snapshotAsync()], [2, now]);
    assert.deepEqual((await harness.service.listAsync(new ListRequest(reference))).checkpoints, []);
    const captured = await captureAsync();
    assert.equal(captured.outcome, CaptureOutcome.Captured);
    const { plan } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, RestoreFolder.presentOf(captured.checkpoint).id, null));
    assert.deepEqual([plan?.steps, await harness.snapshotAsync()], [[], prepared.saved]);
  });

  it("lists, reads and compares checkpoints while the folder of a stopped restore can't be looked up, and deletes nothing", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const second = RestoreFolder.presentOf((await harness.captureAsync(null)).checkpoint);
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    const now = await harness.snapshotAsync();
    failLookups(t, harness.folder, Infinity);

    const { checkpoints } = await harness.service.listAsync(new ListRequest(harness.reference));
    const read = await harness.service.readAsync(new ReadRequest(harness.reference, checkpoint.id, "a.txt", new DiffTarget(second.id), 1024));
    const compared = await harness.service.compareAsync(new CompareRequest(harness.reference, checkpoint.id, second.id));

    assert.ok([checkpoint.id, second.id].every(u => checkpoints.some(v => v.id === u)));
    assert.equal(read.outcome, ReadOutcome.Read);
    assert.ok(compared.changes.some(u => u.path === "a.txt"));
    await assert.rejects(harness.service.deleteFolderAsync(new DeleteFolderRequest(harness.reference)), failure);
    assert.deepEqual(await harness.snapshotAsync(), now);
  });
});
