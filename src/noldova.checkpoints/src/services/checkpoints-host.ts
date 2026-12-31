/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RmOptions, Stats } from "node:fs";
import type { link } from "node:fs/promises";

import {
  CaptureMode,
  CaptureOutcome,
  CaptureResult,
  CheckpointList,
  CheckpointsService,
  CompareOutcome,
  CompareResult,
  DeleteFolderOutcome,
  DeleteFolderResult,
  PreviewOutcome,
  PreviewResult,
  RestoreOutcome,
  RestoreResult,
  type CaptureRequest,
  type CompareRequest,
  type DeleteFolderRequest,
  type DeleteStorageRequest,
  type FinishRestoreRequest,
  type FinishRestoreResult,
  type FilesNotPutBackEvent,
  type ListRequest,
  type PreviewRequest,
  type ReadRequest,
  type ReadResult,
  type ReleaseFolderRequest,
  type RestoreRequest,
  type StorageList
} from "@noldova/checkpoints.protocol";
import type { EventChannel, IModuleLog, IModuleSettings, IRuntimePartContext } from "@noldova/desktop.runtime";

import { FolderStore } from "../models/folder-store.ts";
import type { GitBuild } from "../models/git-build.ts";
import { GitLimits } from "../models/git-limits.ts";
import type { HomeFolder } from "../models/home-folder.ts";
import { NoPlan } from "../models/no-plan.ts";
import type { WatchOpener } from "../models/watch-opener.ts";
import { Resources } from "../resources.ts";
import { AppDatabases } from "./app-databases.ts";
import { BlobStager } from "./blob-stager.ts";
import { CapturePause } from "./capture-pause.ts";
import { ChangeDescriber } from "./change-describer.ts";
import { CheckpointCapture } from "./checkpoint-capture.ts";
import { CheckpointComparer } from "./checkpoint-comparer.ts";
import { CheckpointFileReader } from "./checkpoint-file.reader.ts";
import { CheckpointIdSource } from "./checkpoint-id-source.ts";
import { CheckpointLister } from "./checkpoint-lister.ts";
import type { Clock } from "./clock.ts";
import { DiskFiles } from "./disk-files.ts";
import { EntryReader } from "./entry.reader.ts";
import { Failures } from "./failures.ts";
import { FolderDeleter } from "./folder-deleter.ts";
import { FolderLimit } from "./folder-limit.ts";
import { FolderQueue } from "./folder-queue.ts";
import { FolderWalker } from "./folder-walker.ts";
import { FolderWatches } from "./folder-watches.ts";
import type { FreeSpace } from "./free-space.ts";
import { GitRunner } from "./git-runner.ts";
import { HousekeepingSchedule } from "./housekeeping-schedule.ts";
import { NotPutBackReport } from "./not-put-back-report.ts";
import { ObjectReader } from "./object.reader.ts";
import { PhaseTimes } from "./phase-times.ts";
import { RestoreApplier } from "./restore-applier.ts";
import type { RestoreJournal } from "./restore-journal.ts";
import { RestorePlanner } from "./restore-planner.ts";
import { RestoreRollback } from "./restore-rollback.ts";
import { RestoreRunner } from "./restore-runner.ts";
import { SideLoader } from "./side-loader.ts";
import { StorageReader } from "./storage-reader.ts";
import { StoreHousekeeping } from "./store-housekeeping.ts";
import { StoreOpener } from "./store-opener.ts";
import { StoreReads } from "./store-reads.ts";
import { TreeLister } from "./tree-lister.ts";

export class CheckpointsHost extends CheckpointsService {
  private readonly capture: CheckpointCapture;
  private readonly clock: Clock;
  private readonly pause: CapturePause;
  private readonly comparer: CheckpointComparer;
  private readonly deleter: FolderDeleter;
  private readonly fileReader: CheckpointFileReader;
  private readonly git: GitRunner;
  private readonly home: HomeFolder;
  private readonly lister: CheckpointLister;
  private readonly log: IModuleLog;
  private readonly moduleFolder: string;
  private readonly notPutBack: NotPutBackReport;
  private readonly operations: Set<Promise<unknown>> = new Set();
  private readonly planner: RestorePlanner;
  private readonly queue: FolderQueue = new FolderQueue();
  private readonly runner: RestoreRunner;
  private readonly schedule: HousekeepingSchedule;
  private readonly settings: IModuleSettings;
  private readonly stopping: AbortController = new AbortController();
  private readonly watches: FolderWatches;
  private readonly storage: StorageReader;
  private readonly work: Pick<IRuntimePartContext, "beginWork">;
  private starting: Promise<void> = Promise.resolve();
  private sweeping: Promise<void> = Promise.resolve();

  public constructor(
    context: IRuntimePartContext,
    build: GitBuild,
    platform: string,
    restored: EventChannel,
    heldUp: EventChannel,
    notPutBack: EventChannel,
    paused: EventChannel,
    resumed: EventChannel,
    journals: (file: string) => RestoreJournal,
    hasRoomAsync: typeof FreeSpace.hasRoomAsync,
    hardLinkAsync: typeof link,
    readFreeAsync: typeof FreeSpace.readAsync,
    renameFolderAsync: (from: string, to: string) => Promise<void>,
    removeFolderAsync: (folder: string, options: RmOptions) => Promise<void>,
    statFileAsync: (file: string) => Promise<Pick<Stats, "size">>,
    openWatch: WatchOpener | null,
    home: HomeFolder,
    clock: Clock) {
    super();
    this.clock = clock;
    this.home = home;
    this.work = context;
    const git = new GitRunner(context, build,
      new GitLimits(Resources.methodTimeoutMilliseconds, Resources.batchIdleMilliseconds, Resources.processIdleDelay, Resources.processStopMilliseconds), clock);
    this.git = git;
    this.log = context.log;
    const limit = new FolderLimit(clock);
    const databases = new AppDatabases(context.moduleFolder);
    const walker = new FolderWalker(platform, limit, databases);
    this.watches = new FolderWatches(Object.isNull(openWatch) ? null : async (store, folder, note, lose, signal) => await openWatch(git, store, folder, note, lose, signal),
      context.log, clock, store => this.closeIdle(store));
    const objects = new ObjectReader(git);
    const loader = new SideLoader(objects, new TreeLister(git), walker, new EntryReader(platform), limit);
    this.lister = new CheckpointLister(git);
    this.capture = new CheckpointCapture(git, new StoreOpener(git), walker, this.lister, loader, new CheckpointIdSource(clock), platform, readFreeAsync, context.log, this.watches, limit, clock);
    this.pause = new CapturePause(context, paused, resumed);
    const stager = new BlobStager(git);
    const describer = new ChangeDescriber(objects, limit);
    this.comparer = new CheckpointComparer(loader, describer, this.watches, limit);
    this.planner = new RestorePlanner(loader, describer, this.watches, limit, databases);
    this.notPutBack = new NotPutBackReport(notPutBack, context.moduleFolder, context.log);
    this.runner = new RestoreRunner(this.planner, this.capture, stager, new RestoreApplier(walker, platform, hardLinkAsync), new RestoreRollback(loader, stager, context.log, hardLinkAsync), restored, heldUp,
      this.notPutBack, context.log, journals, hasRoomAsync, limit);
    const reads = new StoreReads();
    this.deleter = new FolderDeleter(context.moduleFolder, context.log, renameFolderAsync, removeFolderAsync, reads);
    this.storage = new StorageReader(t => DiskFiles.promises.readdir(t, { withFileTypes: true }), statFileAsync, reads, t => this.runner.isStoppedAsync(t));
    this.fileReader = new CheckpointFileReader(git, loader, objects, platform, limit, databases);
    this.moduleFolder = context.moduleFolder;
    this.schedule = new HousekeepingSchedule(this.queue, new StoreHousekeeping(git, readFreeAsync, context.log, clock), context.log, context, clock);
    this.settings = context.settings;
  }

  public override async captureAsync(request: CaptureRequest, signal: AbortSignal = Resources.neverCancelled): Promise<CaptureResult> {
    if (this.home.isWithin(request.folder.path))
      return new CaptureResult(CaptureOutcome.HomeFolder, null, null, null);
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    const workStopped = new AbortController();
    return await this.capture.logTimesAsync(store, new PhaseTimes(this.clock), AbortSignal.any([this.stoppedSignalOf(signal), workStopped.signal]), times => this.runAsync(store,
      request.folder.identity, true, Resources.formatCaptureWork(request.folder.path), async stopped => {
        try {
          times.end(Resources.waitPhase);
          const recovered = await this.runner.recoverAsync(store, request.folder.identity, request.folder.path);
          times.end(Resources.recoveryPhase);
          if (!recovered)
            return new CaptureResult(CaptureOutcome.HeldUp, null, null, null);
          const result = await this.capture.captureAsync(store, request.folder.path, request.label,
            this.settings.read(Resources.followIgnoreFilesSetting) === true ? CaptureMode.IgnoreFiles : CaptureMode.EveryFile, request.asOf, stopped, request.paths, times);
          this.pause.report(request.folder.identity, result);
          return result;
        }
        finally {
          if (stopped.aborted)
            workStopped.abort(stopped.reason);
        }
      }, signal));
  }

  public override async compareAsync(request: CompareRequest, signal: AbortSignal = Resources.neverCancelled): Promise<CompareResult> {
    if (this.home.isWithin(request.folder.path))
      return new CompareResult(CompareOutcome.HomeFolder, []);
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return await this.runAsync(store, request.folder.identity, false, null, async stopped => {
      await this.runner.recoverAsync(store, request.folder.identity, request.folder.path);
      return await this.comparer.compareAsync(store, request, stopped);
    }, signal);
  }

  public override async deleteFolderAsync(request: DeleteFolderRequest, signal: AbortSignal = Resources.neverCancelled): Promise<DeleteFolderResult> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return await this.runAsync(store, request.folder.identity, false, Resources.formatDeleteWork(request.folder.path), async stopped => {
      if (request.givesUpRestore)
        return await this.giveUpAsync(store, request, stopped);
      if (!await this.runner.recoverAsync(store, request.folder.identity, request.folder.path))
        return new DeleteFolderResult(DeleteFolderOutcome.HeldUp);
      return await this.deleteStoreAsync(store, stopped);
    }, signal);
  }

  public override async deleteStorageAsync(request: DeleteStorageRequest, signal: AbortSignal = Resources.neverCancelled): Promise<DeleteFolderResult> {
    const store = new FolderStore(this.moduleFolder, request.identity);
    return await this.runAsync(store, request.identity, false, Resources.deleteStorageWork, async stopped =>
      await this.runner.isHeldUpAsync(store) ? new DeleteFolderResult(DeleteFolderOutcome.HeldUp) : await this.deleteStoreAsync(store, stopped), signal);
  }

  public override async finishRestoreAsync(request: FinishRestoreRequest, signal: AbortSignal = Resources.neverCancelled): Promise<FinishRestoreResult> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return await this.runAsync(store, request.folder.identity, true, Resources.formatRestoreWork(request.folder.path), () =>
      this.runner.finishStoppedAsync(store, request.folder.identity, request.folder.path), signal);
  }

  public override async listAsync(request: ListRequest, signal: AbortSignal = Resources.neverCancelled): Promise<CheckpointList> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return new CheckpointList(await this.runAsync(store, request.folder.identity, false, null, async stopped => {
      await this.runner.recoverAsync(store, request.folder.identity, request.folder.path);
      return await this.lister.listAsync(store, stopped);
    }, signal));
  }

  public override async previewRestoreAsync(request: PreviewRequest, signal: AbortSignal = Resources.neverCancelled): Promise<PreviewResult> {
    if (this.home.isWithin(request.folder.path))
      return new PreviewResult(PreviewOutcome.HomeFolder, null);
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    const planned = await this.runAsync(store, request.folder.identity, false, null, async stopped => {
      if (!await this.runner.recoverAsync(store, request.folder.identity, request.folder.path))
        return NoPlan.HeldUp;
      return await this.planner.previewAsync(store, request.folder, request.checkpoint, request.paths, stopped);
    }, signal);
    return planned instanceof NoPlan ? new PreviewResult(planned.preview, null) : new PreviewResult(PreviewOutcome.Planned, planned.plan);
  }

  public override async readAsync(request: ReadRequest, signal: AbortSignal = Resources.neverCancelled): Promise<ReadResult> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return await this.runAsync(store, request.folder.identity, false, null, async stopped => {
      await this.runner.recoverAsync(store, request.folder.identity, request.folder.path);
      return await this.fileReader.readAsync(store, request, stopped);
    }, signal);
  }

  public override async releaseFolderAsync(request: ReleaseFolderRequest, signal: AbortSignal = Resources.neverCancelled): Promise<void> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    await this.runAsync(store, request.folder.identity, false, null, async () => {
      await this.watches.closeAsync(store);
      await this.git.stopStoreAsync(store);
    }, signal);
  }

  public override async restoreAsync(request: RestoreRequest, signal: AbortSignal = Resources.neverCancelled): Promise<RestoreResult> {
    if (this.home.isWithin(request.folder.path))
      return new RestoreResult(RestoreOutcome.HomeFolder, null, null);
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return await this.runAsync(store, request.folder.identity, true, Resources.formatRestoreWork(request.folder.path), stopped => this.runner.restoreAsync(store, request, stopped),
      signal);
  }

  public override async storageAsync(signal: AbortSignal = Resources.neverCancelled): Promise<StorageList> {
    return await this.trackAsync(this.storage.readAsync(this.moduleFolder, this.stoppedSignalOf(signal)));
  }

  public override onFilesNotPutBack(listener: (event: FilesNotPutBackEvent) => void | Promise<void>): () => void {
    return this.notPutBack.listen(listener);
  }

  public startSweep(): void {
    this.sweeping = this.deleter.sweepAsync(this.stopping.signal);
  }

  public startGitOnce(): void {
    this.starting = this.git.startOnceAsync(this.moduleFolder, this.stopping.signal).then(
      t => this.log.write(Resources.formatGitStarted(Math.round(t))),
      (error: unknown) => {
        if (!this.stopping.signal.aborted || error !== this.stopping.signal.reason)
          this.log.write(Resources.formatGitStartFailed(Failures.messageOf(error)));
      });
  }

  public async stopAsync(): Promise<void> {
    this.stopping.abort();
    await this.schedule.stopAsync();
    await Promise.allSettled(this.operations);
    await this.sweeping;
    await this.starting;
    await this.watches.closeAllAsync();
    await this.git.stopAllAsync();
  }

  private async runAsync<T>(store: FolderStore, identity: string, writes: boolean, work: string | null, operation: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal): Promise<T> {
    const stopped = this.stoppedSignalOf(signal);
    this.notPutBack.handOver(identity);
    return await this.trackAsync(this.schedule.runAsync(store, identity, writes, () => this.queue.runAsync(identity, async () => {
      const item = Object.isNull(work) ? null : this.work.beginWork(work);
      const ending = Object.isNull(item) ? stopped : AbortSignal.any([stopped, item.signal]);
      try {
        return await operation(ending);
      }
      finally {
        item?.[Symbol.dispose]();
        if (ending.aborted)
          await this.git.stopStoreAsync(store);
      }
    }, stopped)));
  }

  // Closes a watch its idle timer found unused, in the folder's turn so no capture or compare is using it. The close logs
  // its own failure, and the turn ends otherwise only as the module stops, which closes every watch itself.
  private closeIdle(store: FolderStore): void {
    const closing = this.runAsync(store, store.identity, false, null, async () => await this.watches.closeIdleAsync(store), Resources.neverCancelled);
    void closing.catch(() => undefined);
  }

  private async giveUpAsync(store: FolderStore, request: DeleteFolderRequest, signal: AbortSignal): Promise<DeleteFolderResult> {
    const given = await this.runner.giveUpAsync(store, request.folder.identity, request.folder.path);
    if (given.outcome === DeleteFolderOutcome.Deleted)
      await this.deleteStoreAsync(store, signal);
    return given;
  }

  private async deleteStoreAsync(store: FolderStore, signal: AbortSignal): Promise<DeleteFolderResult> {
    await this.git.stopStoreAsync(store);
    this.lister.forget(store);
    await this.watches.closeAsync(store);
    await this.deleter.deleteAsync(store, signal);
    return new DeleteFolderResult(DeleteFolderOutcome.Deleted);
  }

  private stoppedSignalOf(signal: AbortSignal): AbortSignal {
    return AbortSignal.any([signal, this.stopping.signal]);
  }

  private async trackAsync<T>(running: Promise<T>): Promise<T> {
    this.operations.add(running);
    try {
      return await running;
    }
    finally {
      this.operations.delete(running);
    }
  }
}
