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
  CaptureOutcome, CaptureRequest, type CheckpointsService, CompareOutcome, CompareRequest, DeleteFolderOutcome, DiffTarget, FinishRestoreOutcome, FolderReference, ListRequest,
  PreviewOutcome, PreviewRequest, ReadOutcome, ReadRequest, RestoreOutcome, type RestorePlan, RestoreRequest
} from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { DiskFiles } from "../../src/services/disk-files.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRestore } from "../fixtures/stopped-restore.fixture.ts";

describe("CheckpointsHost while it can't find out whether a folder is held up", () => {
  const failure = Object.assign(new Error("EIO: i/o error"), { code: "EIO" });
  const calls = [
    { name: "a checkpoint", held: CaptureOutcome.HeldUp, askAsync: async (service: CheckpointsService, reference: FolderReference): Promise<unknown> =>
      (await service.captureAsync(new CaptureRequest(reference, null))).outcome },
    { name: "a restore", held: RestoreOutcome.HeldUp, askAsync: async (service: CheckpointsService, reference: FolderReference, plan: RestorePlan): Promise<unknown> =>
      (await service.restoreAsync(new RestoreRequest(reference, plan))).outcome },
    { name: "a preview", held: PreviewOutcome.HeldUp, askAsync: async (service: CheckpointsService, reference: FolderReference, plan: RestorePlan): Promise<unknown> =>
      (await service.previewRestoreAsync(new PreviewRequest(reference, plan.checkpoint, null))).outcome }
  ];

  // Stops a restore of the first identity once it moved files aside, with a checkpoint of the other identity and a plan to restore it made before.
  const stopAsync = async (t: TestContext): Promise<{ readonly harness: CheckpointsHarness; readonly plan: RestorePlan; readonly reference: FolderReference }> => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const reference = new FolderReference("project-2", harness.folder);
    const kept = RestoreFolder.presentOf((await harness.service.captureAsync(new CaptureRequest(reference, null))).checkpoint);
    await harness.writeAsync("a.txt", "changed again");
    const { plan } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, kept.id, null));
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    assert.equal(await harness.fileTextAsync("a.txt"), null);
    return { harness, plan: RestoreFolder.presentOf(plan), reference };
  };

  // Fails the lookups of a folder for which it is asked, counted from 1, and leaves everything else that reads the folder alone.
  const failLookups = (t: TestContext, folder: string, isFailing: (lookup: number) => boolean): void => {
    let lookups = 0;
    const { realpath } = DiskFiles.promises;
    t.mock.method(DiskFiles.promises, "realpath", async (location: string) => {
      if (location === folder && isFailing(++lookups))
        throw failure;
      return await realpath(location);
    });
  };

  for (const { name, held, askAsync } of calls)
    for (const failing of [1, 2])
      it(`answers HeldUp for ${name} when lookup ${failing} of the folder fails, and goes on with the next call`, async t => {
        const { harness, plan, reference } = await stopAsync(t);
        failLookups(t, harness.folder, lookup => lookup === failing);

        assert.equal(await askAsync(harness.service, reference, plan), held);

        assert.deepEqual((await harness.service.listAsync(new ListRequest(reference))).checkpoints.map(u => u.id), [plan.checkpoint]);
        const captured = await harness.service.captureAsync(new CaptureRequest(reference, null));
        const { plan: rest } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, RestoreFolder.presentOf(captured.checkpoint).id, null));
        assert.deepEqual([captured.outcome, rest?.steps], [CaptureOutcome.Captured, []]);
        assert.ok(CheckpointsContext.messagesOf(harness.context.log).some(u => u.includes("The folder project-2 counts as held up") && u.endsWith("Error EIO")));
        await RestoreFolder.of(harness).assertCleanAsync();
      });

  it("answers HeldUp for a checkpoint, a restore and a preview, and changes nothing, while every lookup of the folder fails", async t => {
    const { harness, plan, reference } = await stopAsync(t);
    const now = await harness.snapshotAsync();
    failLookups(t, harness.folder, () => true);

    const answers: unknown[] = [];
    for (const { askAsync } of calls)
      answers.push(await askAsync(harness.service, reference, plan));

    assert.deepEqual(answers, calls.map(({ held }) => held));
    assert.deepEqual(await harness.snapshotAsync(), now);
  });

  it("answers HeldUp for a checkpoint, a restore and a preview while the other identity's journal can't be read", async t => {
    const { harness, plan, reference } = await stopAsync(t);
    const now = await harness.snapshotAsync();
    t.mock.method(RestoreJournal.prototype, "peekAsync", async () => await Promise.reject(failure));

    const answers: unknown[] = [];
    for (const { askAsync } of calls)
      answers.push(await askAsync(harness.service, reference, plan));

    assert.deepEqual(answers, calls.map(({ held }) => held));
    assert.deepEqual(await harness.snapshotAsync(), now);
  });

  it("lists, reads and compares saved checkpoints while the folder of a stopped restore can't be looked up, and neither finishes it nor deletes them", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const second = RestoreFolder.presentOf((await harness.captureAsync(null)).checkpoint);
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    const now = await harness.snapshotAsync();
    failLookups(t, harness.folder, () => true);

    const { checkpoints } = await harness.service.listAsync(new ListRequest(harness.reference));
    const read = await harness.service.readAsync(new ReadRequest(harness.reference, checkpoint.id, "a.txt", new DiffTarget(second.id), 1024));
    const compared = await harness.service.compareAsync(new CompareRequest(harness.reference, checkpoint.id, second.id));

    assert.ok([checkpoint.id, second.id].every(u => checkpoints.some(v => v.id === u)));
    assert.deepEqual([read.outcome, compared.outcome], [ReadOutcome.Read, CompareOutcome.Compared]);
    assert.equal((await harness.finishRestoreAsync()).outcome, FinishRestoreOutcome.HeldUp);
    for (const givesUp of [false, true])
      assert.equal((await harness.deleteFolderAsync(givesUp)).outcome, DeleteFolderOutcome.HeldUp);
    assert.deepEqual(await harness.snapshotAsync(), now);
  });
});
