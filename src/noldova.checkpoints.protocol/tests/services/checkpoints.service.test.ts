/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CaptureResult,
  CheckpointList,
  CheckpointsService,
  CompareResult,
  DeleteFolderResult,
  FinishRestoreResult,
  PreviewResult,
  ReadResult,
  RestoreResult,
  StorageList
} from "@noldova/checkpoints.protocol";

class SampleService extends CheckpointsService {
  public captureAsync(): Promise<CaptureResult> {
    return Promise.reject(new Error("Not used."));
  }

  public compareAsync(): Promise<CompareResult> {
    return Promise.reject(new Error("Not used."));
  }

  public deleteFolderAsync(): Promise<DeleteFolderResult> {
    return Promise.reject(new Error("Not used."));
  }

  public deleteStorageAsync(): Promise<DeleteFolderResult> {
    return Promise.reject(new Error("Not used."));
  }

  public finishRestoreAsync(): Promise<FinishRestoreResult> {
    return Promise.reject(new Error("Not used."));
  }

  public listAsync(): Promise<CheckpointList> {
    return Promise.reject(new Error("Not used."));
  }

  public onFilesNotPutBack(): () => void {
    return () => undefined;
  }

  public previewRestoreAsync(): Promise<PreviewResult> {
    return Promise.reject(new Error("Not used."));
  }

  public readAsync(): Promise<ReadResult> {
    return Promise.reject(new Error("Not used."));
  }

  public releaseFolderAsync(): Promise<void> {
    return Promise.reject(new Error("Not used."));
  }

  public restoreAsync(): Promise<RestoreResult> {
    return Promise.reject(new Error("Not used."));
  }

  public storageAsync(): Promise<StorageList> {
    return Promise.reject(new Error("Not used."));
  }
}

describe("CheckpointsService", { concurrency: true }, () => {
  it("brands each service, so is takes it", () => {
    assert.ok(CheckpointsService.is(new SampleService()));
  });

  it("takes a value another copy of the protocol branded, which instanceof refuses", () => {
    const branded = { [Symbol.for("noldova.checkpoints.service.v1")]: true };

    assert.deepEqual([CheckpointsService.is(branded), branded instanceof CheckpointsService], [true, false]);
  });

  it("refuses a value without the brand, with another value under it, or with another version's brand", () => {
    const values: readonly unknown[] = [null, undefined, 1, "checkpoints.service", {}, { [Symbol.for("noldova.checkpoints.service.v1")]: "true" },
      { [Symbol.for("noldova.checkpoints.service.v1")]: false }, { [Symbol.for("noldova.checkpoints.service.v2")]: true }];

    assert.deepEqual(values.map(t => CheckpointsService.is(t)), values.map(() => false));
  });
});
