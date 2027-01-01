/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";

import {
  CaptureRequest, type CaptureResult, type CheckpointsService, DiffTarget, FolderReference, PreviewRequest, ReadOutcome, ReadRequest, type ReadResult
} from "@noldova/checkpoints.protocol";

import type { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";
import { RestoreFolder } from "./restore-folder.fixture.ts";

// A second identity of a harness's folder.
export class OtherIdentity {
  public static readonly identity: string = "project-2";

  public static referenceOf(folder: string): FolderReference {
    return new FolderReference(OtherIdentity.identity, folder);
  }

  public static async captureAsync(service: CheckpointsService, folder: string): Promise<CaptureResult> {
    return await service.captureAsync(new CaptureRequest(OtherIdentity.referenceOf(folder), null));
  }

  // The paths a checkpoint of the other identity doesn't hold as they are in the folder.
  public static async missedAsync(service: CheckpointsService, folder: string, { checkpoint }: CaptureResult): Promise<readonly string[]> {
    const { plan } = await service.previewRestoreAsync(new PreviewRequest(OtherIdentity.referenceOf(folder), RestoreFolder.presentOf(checkpoint).id, null));
    return RestoreFolder.presentOf(plan).steps.map(t => t.path);
  }

  // Has the other identity keep the folder as it is before the restore, and asks for a file of it beside what the folder has then.
  public static async keepAsync(harness: CheckpointsHarness): Promise<ReadRequest> {
    const { checkpoint } = await OtherIdentity.captureAsync(harness.service, harness.folder);
    return new ReadRequest(OtherIdentity.referenceOf(harness.folder), RestoreFolder.presentOf(checkpoint).id, "a.txt", new DiffTarget(null), 1024);
  }

  public static assertWholeDiff({ outcome, content }: ReadResult): void {
    assert.equal(outcome, ReadOutcome.Read);
    assert.deepEqual(Buffer.from(content).toString("utf8").split("\n").filter(t => /^[-+]/u.test(t)), ["-a, changed", "+a"]);
  }
}
