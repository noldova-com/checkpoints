/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";

import "@noldova/context.core";
import {
  CaptureOutcome, CaptureRequest, CompareOutcome, CompareRequest, DeleteFolderOutcome, DiffTarget, FinishRestoreOutcome, ListRequest, PreviewRequest, ReadOutcome, ReadRequest
} from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { DiskFiles } from "../../src/services/disk-files.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { FolderAsk } from "../fixtures/folder-ask.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedOther } from "../fixtures/stopped-other.fixture.ts";
import { StoppedRestore } from "../fixtures/stopped-restore.fixture.ts";

it("counts a folder that can't be looked up as held up", async t => {
  // Fails the lookups of a folder for which it is asked, counted from 1, and leaves everything else that reads the folder alone.
  const failLookups = (u: TestContext, folder: string, isFailing: (lookup: number) => boolean): void => {
    let lookups = 0;
    const { realpath } = DiskFiles.promises;
    u.mock.method(DiskFiles.promises, "realpath", async (location: string) => {
      if (location === folder && isFailing(++lookups))
        throw new FailureFixture("EIO: i/o error", "EIO");
      return await realpath(location);
    });
  };

  for (const { name, held, askAsync } of FolderAsk.all)
    for (const failing of [1, 2])
      await t.test(`answers HeldUp for ${name} when lookup ${failing} of the folder fails, and goes on with the next call`, async u => {
        const { harness, plan, reference } = await StoppedOther.stopAsync(u);
        failLookups(u, harness.folder, lookup => lookup === failing);

        assert.equal(await askAsync(harness.service, reference, plan), held);

        assert.deepEqual((await harness.service.listAsync(new ListRequest(reference))).checkpoints.map(v => v.id), [plan.checkpoint]);
        const captured = await harness.service.captureAsync(new CaptureRequest(reference, null));
        const { plan: rest } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, RestoreFolder.presentOf(captured.checkpoint).id, null));
        assert.deepEqual([captured.outcome, rest?.steps], [CaptureOutcome.Captured, []]);
        assert.ok(CheckpointsContext.messagesOf(harness.context.log).some(v => v.includes("The folder project-2 counts as held up") && v.endsWith("Error EIO")));
        await RestoreFolder.of(harness).assertCleanAsync();
      });

  await t.test("answers HeldUp for a checkpoint, a restore and a preview, and changes nothing, while every lookup of the folder fails", async u => {
    const stopped = await StoppedOther.stopAsync(u);
    failLookups(u, stopped.harness.folder, () => true);

    await stopped.assertHeldAsync();
  });

  await t.test("lists, reads and compares saved checkpoints while the folder of a stopped restore can't be looked up, and neither finishes it nor deletes them", async u => {
    const harness = await CheckpointsHarness.startAsync(u);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const second = RestoreFolder.presentOf((await harness.captureAsync(null)).checkpoint);
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    const now = await harness.snapshotAsync();
    failLookups(u, harness.folder, () => true);

    const { checkpoints } = await harness.service.listAsync(new ListRequest(harness.reference));
    const read = await harness.service.readAsync(new ReadRequest(harness.reference, checkpoint.id, "a.txt", new DiffTarget(second.id), 1024));
    const compared = await harness.service.compareAsync(new CompareRequest(harness.reference, checkpoint.id, second.id));

    assert.ok([checkpoint.id, second.id].every(v => checkpoints.some(w => w.id === v)));
    assert.deepEqual([read.outcome, compared.outcome], [ReadOutcome.Read, CompareOutcome.Compared]);
    assert.equal((await harness.finishRestoreAsync()).outcome, FinishRestoreOutcome.HeldUp);
    for (const givesUp of [false, true])
      assert.equal((await harness.deleteFolderAsync(givesUp)).outcome, DeleteFolderOutcome.HeldUp);
    assert.deepEqual(await harness.snapshotAsync(), now);
  });
});
