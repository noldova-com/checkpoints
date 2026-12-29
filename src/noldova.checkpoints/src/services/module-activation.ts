/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { homedir } from "node:os";

import {
  CapturePausedEvent,
  CaptureRequest,
  CaptureResumedEvent,
  CheckpointsNames,
  CompareRequest,
  DeleteFolderRequest,
  DeleteStorageRequest,
  FilesNotPutBackEvent,
  FinishRestoreRequest,
  ListRequest,
  PreviewRequest,
  ReadRequest,
  ReleaseFolderRequest,
  RestoredEvent,
  RestoreHeldUpEvent,
  ProtocolException,
  RestoreRequest,
  StorageRequest
} from "@noldova/checkpoints.protocol";
import { ExceptionOptions } from "@noldova/context.exceptions";
import { Failure, FailureCode } from "@noldova/desktop.protocol";
import { MethodFailureException, type IRuntimePartContext } from "@noldova/desktop.runtime";

import { CheckpointsHost } from "./checkpoints-host.ts";
import { HomeFolder } from "../models/home-folder.ts";
import type { WatchOpener } from "../models/watch-opener.ts";
import type { Clock } from "./clock.ts";
import { DiskFiles } from "./disk-files.ts";
import { FreeSpace } from "./free-space.ts";
import { GitBuildLocator } from "./git-build.locator.ts";
import { RestoreJournal } from "./restore-journal.ts";

export class ModuleActivation {
  public static async activateAsync(context: IRuntimePartContext, clock: Clock, openWatch: WatchOpener | null): Promise<CheckpointsHost> {
    const build = await new GitBuildLocator(import.meta.dirname).locateAsync(process.platform, process.arch);
    const restored = context.declareEvent(RestoredEvent.event);
    const heldUp = context.declareEvent(RestoreHeldUpEvent.event);
    const notPutBack = context.declareEvent(FilesNotPutBackEvent.event);
    const paused = context.declareEvent(CapturePausedEvent.event);
    const resumed = context.declareEvent(CaptureResumedEvent.event);
    const service = new CheckpointsHost(context, build, process.platform, restored, heldUp, notPutBack, paused, resumed, t => new RestoreJournal(t), FreeSpace.hasRoomAsync, DiskFiles.promises.link,
      FreeSpace.readAsync, DiskFiles.promises.rename, DiskFiles.promises.rm, DiskFiles.promises.lstat, openWatch, new HomeFolder(homedir()), clock);
    context.publishService(CheckpointsNames.service, service);
    context.registerMethod(CaptureRequest.method, { handleAsync: async t => (await service.captureAsync(ModuleActivation.request(() => CaptureRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(ListRequest.method, { handleAsync: async t => (await service.listAsync(ModuleActivation.request(() => ListRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(CompareRequest.method, { handleAsync: async t => (await service.compareAsync(ModuleActivation.request(() => CompareRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(PreviewRequest.method, { handleAsync: async t => (await service.previewRestoreAsync(ModuleActivation.request(() => PreviewRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(RestoreRequest.method, { handleAsync: async t => (await service.restoreAsync(ModuleActivation.request(() => RestoreRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(ReadRequest.method, { handleAsync: async t => (await service.readAsync(ModuleActivation.request(() => ReadRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(StorageRequest.method, {
      handleAsync: async t => {
        ModuleActivation.request(() => StorageRequest.fromJson(t.payload));
        return (await service.storageAsync(t.signal)).toJson();
      }
    });
    context.registerMethod(DeleteFolderRequest.method, { handleAsync: async t => (await service.deleteFolderAsync(ModuleActivation.request(() => DeleteFolderRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(DeleteStorageRequest.method, { handleAsync: async t => (await service.deleteStorageAsync(ModuleActivation.request(() => DeleteStorageRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(FinishRestoreRequest.method, { handleAsync: async t => (await service.finishRestoreAsync(ModuleActivation.request(() => FinishRestoreRequest.fromJson(t.payload)), t.signal)).toJson() });
    context.registerMethod(ReleaseFolderRequest.method, {
      handleAsync: async t => {
        await service.releaseFolderAsync(ModuleActivation.request(() => ReleaseFolderRequest.fromJson(t.payload)), t.signal);
        return null;
      }
    });
    service.startSweep();
    service.startGitOnce();
    return service;
  }

  private static request<T>(read: () => T): T {
    try {
      return read();
    }
    catch (error) {
      if (!(error instanceof ProtocolException))
        throw error;
      throw new MethodFailureException(new Failure(FailureCode.InvalidParams, error.message), new ExceptionOptions(error));
    }
  }
}
