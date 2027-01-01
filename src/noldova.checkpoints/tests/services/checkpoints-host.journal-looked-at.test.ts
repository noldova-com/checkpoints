/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome, FolderReference, RestoreOutcome, RestorePlan, RestoreRequest } from "@noldova/checkpoints.protocol";

import type { JournalReading } from "../../src/models/journal-reading.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { OtherIdentity } from "../fixtures/other-identity.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

it("ends a stopped restore of the other identity also while that one looks at its journal for a restore in another folder", async t => {
  const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
  const elsewhere = path.join(harness.root, "elsewhere");
  await mkdir(elsewhere);
  const { promise: looking, resolve: look } = Promise.withResolvers<void>();
  const { promise: peeked, resolve: peek } = Promise.withResolvers<void>();
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  const { readAsync, peekAsync } = RestoreJournal.prototype;
  let held: string | null = null;
  t.mock.method(RestoreJournal.prototype, "readAsync", async function (this: RestoreJournal): Promise<JournalReading | null> {
    held ??= this.file;
    look();
    if (this.file === held)
      await released;
    return await readAsync.call(this);
  });
  const plan = new RestorePlan(prepared.checkpoint.id, [], [], 0, 0, "0".repeat(64), null);
  const restoring = harness.service.restoreAsync(new RestoreRequest(new FolderReference(CheckpointsHarness.identity, elsewhere), plan));
  await looking;
  t.mock.method(RestoreJournal.prototype, "peekAsync", async function (this: RestoreJournal): Promise<JournalReading | null> {
    const reading = await peekAsync.call(this);
    peek();
    return reading;
  });

  const capturing = OtherIdentity.captureAsync(harness.service, harness.folder);
  await Promise.race([peeked, capturing]);
  release();

  assert.equal((await restoring).outcome, RestoreOutcome.HeldUp);
  const captured = await capturing;
  assert.equal(captured.outcome, CaptureOutcome.Captured);
  assert.deepEqual(await OtherIdentity.missedAsync(harness.service, harness.folder, captured), []);
  assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
});
