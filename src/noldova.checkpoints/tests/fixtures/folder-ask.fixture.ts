/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import {
  CaptureOutcome, CaptureRequest, type CheckpointsService, type FolderReference, PreviewOutcome, PreviewRequest, RestoreOutcome, type RestorePlan, RestoreRequest
} from "@noldova/checkpoints.protocol";

// A call that keeps what the folder holds, plans by it or changes it, with its answers while the folder is held up and while it is missing.
export class FolderAsk {
  public static readonly all: readonly FolderAsk[] = [
    new FolderAsk("a checkpoint", CaptureOutcome.HeldUp, CaptureOutcome.FolderMissing, async (service, reference) =>
      (await service.captureAsync(new CaptureRequest(reference, null))).outcome),
    new FolderAsk("a restore", RestoreOutcome.HeldUp, RestoreOutcome.FolderMissing, async (service, reference, plan) =>
      (await service.restoreAsync(new RestoreRequest(reference, plan))).outcome),
    new FolderAsk("a preview", PreviewOutcome.HeldUp, PreviewOutcome.FolderMissing, async (service, reference, plan) =>
      (await service.previewRestoreAsync(new PreviewRequest(reference, plan.checkpoint, null))).outcome)
  ];

  public readonly askAsync: (service: CheckpointsService, reference: FolderReference, plan: RestorePlan) => Promise<unknown>;
  public readonly held: unknown;
  public readonly missing: unknown;
  public readonly name: string;

  private constructor(name: string, held: unknown, missing: unknown,
    askAsync: (service: CheckpointsService, reference: FolderReference, plan: RestorePlan) => Promise<unknown>) {
    this.askAsync = askAsync;
    this.held = held;
    this.missing = missing;
    this.name = name;
  }
}
