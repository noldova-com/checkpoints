/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import { type FolderReference, PreviewRequest, type RestorePlan } from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";
import { FolderAsk } from "./folder-ask.fixture.ts";
import type { ICleanups } from "./i-cleanups.fixture.ts";
import { OtherIdentity } from "./other-identity.fixture.ts";
import { PreparedRestore } from "./prepared-restore.fixture.ts";
import { RestoreFolder } from "./restore-folder.fixture.ts";
import { StopPoint } from "./stop-point.fixture.ts";
import { StoppedRestore } from "./stopped-restore.fixture.ts";

// A folder whose restore stopped once it moved files aside, with a checkpoint of the folder's other identity and a plan to restore it made before.
export class StoppedOther {
  public readonly harness: CheckpointsHarness;
  public readonly plan: RestorePlan;
  public readonly reference: FolderReference;

  private constructor(harness: CheckpointsHarness, plan: RestorePlan, reference: FolderReference) {
    this.harness = harness;
    this.plan = plan;
    this.reference = reference;
  }

  public static async stopAsync(t: ICleanups): Promise<StoppedOther> {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const reference = OtherIdentity.referenceOf(harness.folder);
    const kept = RestoreFolder.presentOf((await OtherIdentity.captureAsync(harness.service, harness.folder)).checkpoint);
    await harness.writeAsync("a.txt", "changed again");
    const { plan } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, kept.id, null));
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    assert.equal(await harness.fileTextAsync("a.txt"), null);
    return new StoppedOther(harness, RestoreFolder.presentOf(plan), reference);
  }

  // Asks for a checkpoint, a restore and a preview as the other identity, which are all held up and change nothing.
  public async assertHeldAsync(): Promise<void> {
    const now = await this.harness.snapshotAsync();
    const answers: unknown[] = [];
    for (const ask of FolderAsk.all)
      answers.push(await ask.askAsync(this.harness.service, this.reference, this.plan));

    assert.deepEqual(answers, FolderAsk.all.map(t => t.held));
    assert.deepEqual(await this.harness.snapshotAsync(), now);
  }
}
