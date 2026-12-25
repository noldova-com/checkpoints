/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { CaptureRequest } from "../models/capture-request.ts";
import type { CaptureResult } from "../models/capture-result.ts";
import type { CheckpointList } from "../models/checkpoint-list.ts";
import { CheckpointsNames } from "../models/checkpoints-names.ts";
import type { CompareRequest } from "../models/compare-request.ts";
import type { CompareResult } from "../models/compare-result.ts";
import type { DeleteFolderRequest } from "../models/delete-folder-request.ts";
import type { DeleteFolderResult } from "../models/delete-folder-result.ts";
import type { DeleteStorageRequest } from "../models/delete-storage-request.ts";
import type { FilesNotPutBackEvent } from "../models/files-not-put-back-event.ts";
import type { FinishRestoreRequest } from "../models/finish-restore-request.ts";
import type { FinishRestoreResult } from "../models/finish-restore-result.ts";
import type { ListRequest } from "../models/list-request.ts";
import type { PreviewRequest } from "../models/preview-request.ts";
import type { PreviewResult } from "../models/preview-result.ts";
import type { ReadRequest } from "../models/read-request.ts";
import type { ReadResult } from "../models/read-result.ts";
import type { ReleaseFolderRequest } from "../models/release-folder-request.ts";
import type { RestoreRequest } from "../models/restore-request.ts";
import type { RestoreResult } from "../models/restore-result.ts";
import type { StorageList } from "../models/storage-list.ts";

export abstract class CheckpointsService {
  public readonly [CheckpointsNames.serviceBrand]: true = true;

  public static is(value: unknown): value is CheckpointsService {
    return Object.isObject(value) && CheckpointsNames.serviceBrand in value && value[CheckpointsNames.serviceBrand] === true;
  }

  public abstract captureAsync(request: CaptureRequest, signal?: AbortSignal): Promise<CaptureResult>;

  public abstract compareAsync(request: CompareRequest, signal?: AbortSignal): Promise<CompareResult>;

  public abstract deleteFolderAsync(request: DeleteFolderRequest, signal?: AbortSignal): Promise<DeleteFolderResult>;

  public abstract deleteStorageAsync(request: DeleteStorageRequest, signal?: AbortSignal): Promise<DeleteFolderResult>;

  public abstract finishRestoreAsync(request: FinishRestoreRequest, signal?: AbortSignal): Promise<FinishRestoreResult>;

  public abstract listAsync(request: ListRequest, signal?: AbortSignal): Promise<CheckpointList>;

  public abstract onFilesNotPutBack(listener: (event: FilesNotPutBackEvent) => void | Promise<void>): () => void;

  public abstract previewRestoreAsync(request: PreviewRequest, signal?: AbortSignal): Promise<PreviewResult>;

  public abstract readAsync(request: ReadRequest, signal?: AbortSignal): Promise<ReadResult>;

  public abstract releaseFolderAsync(request: ReleaseFolderRequest, signal?: AbortSignal): Promise<void>;

  public abstract restoreAsync(request: RestoreRequest, signal?: AbortSignal): Promise<RestoreResult>;

  public abstract storageAsync(signal?: AbortSignal): Promise<StorageList>;
}
