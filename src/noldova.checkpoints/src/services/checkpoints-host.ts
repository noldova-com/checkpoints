/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RmOptions, Stats } from "node:fs";
import type { link } from "node:fs/promises";
import path from "node:path";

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
  FinishRestoreOutcome,
  FinishRestoreResult,
  PreviewOutcome,
  PreviewResult,
  RestoreOutcome,
  RestoreResult,
  type CaptureRequest,
  type CompareRequest,
  type DeleteFolderRequest,
  type DeleteStorageRequest,
  type FinishRestoreRequest,
  type FilesNotPutBackEvent,
  type FolderReference,
  type ListRequest,
  type PreviewRequest,
  type ReadRequest,
  type ReadResult,
  type ReleaseFolderRequest,
  type RestoreRequest,
  type StorageList
} from "@noldova/checkpoints.protocol";
import type { EventChannel, IModuleLog, IModuleSettings, IRuntimePartContext } from "@noldova/desktop.runtime";

import { FolderWalkStalledException } from "../exceptions/folder-walk-stalled.exception.ts";
import { FolderAnswer } from "../models/folder-answer.ts";
import { FolderHold } from "../models/folder-hold.ts";
import type { FolderPlace } from "../models/folder-place.ts";
import { FolderStore } from "../models/folder-store.ts";
import { FolderUse } from "../models/folder-use.ts";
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
import { StoppedRestores } from "./stopped-restores.ts";
import { StorageReader } from "./storage-reader.ts";
import { StoreHousekeeping } from "./store-housekeeping.ts";
import { StoreOpener } from "./store-opener.ts";
import { StoreReads } from "./store-reads.ts";
import { TreeLister } from "./tree-lister.ts";

export class CheckpointsHost extends CheckpointsService {
  private readonly capture: CheckpointCapture;
  private readonly clock: Clock;
  private readonly folders: FolderQueue = new FolderQueue();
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
  private readonly limit: FolderLimit;
  private readonly operations: Set<Promise<unknown>> = new Set();
  private readonly order: FolderQueue = new FolderQueue();
  private readonly planner: RestorePlanner;
  private readonly queue: FolderQueue = new FolderQueue();
  private readonly runner: RestoreRunner;
  private readonly schedule: HousekeepingSchedule;
  private readonly settings: IModuleSettings;
  private readonly stopped: StoppedRestores;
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
    this.limit = limit;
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
    this.stopped = new StoppedRestores(context.moduleFolder, journals, t => this.runner.isStoppedAsync(t));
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
    return await this.capture.logTimesAsync(store, new PhaseTimes(this.clock), AbortSignal.any([this.stoppedSignalOf(signal), workStopped.signal]), times => this.runInFolderAsync(store,
      request.folder, FolderUse.Reads, true, Resources.formatCaptureWork(request.folder.path), async (stopped, hold) => {
        try {
          times.end(Resources.waitPhase);
          const isHeld = await this.isHeldAsync(store, request.folder, hold);
          times.end(Resources.recoveryPhase);
          if (isHeld)
            return new CaptureResult(CaptureOutcome.HeldUp, null, null, null);
          if (hold === FolderHold.Missing)
            return new CaptureResult(CaptureOutcome.FolderMissing, null, null, null);
          const result = await this.capture.captureAsync(store, request.folder.path, request.label,
            this.settings.read(Resources.followIgnoreFilesSetting) === true ? CaptureMode.IgnoreFiles : CaptureMode.EveryFile, request.asOf, stopped, request.paths, times)
            .catch((error: unknown) => this.answerFailedAsync(error, request.folder.identity, stopped));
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
    const use = Object.isNull(request.to) ? FolderUse.Reads : FolderUse.Store;
    return await this.runInFolderAsync(store, request.folder, use, false, null, async (stopped, hold) => {
      if (hold !== FolderHold.Unknown)
        await this.runner.recoverAsync(store, request.folder.identity, request.folder.path);
      return await this.comparer.compareAsync(store, request, stopped);
    }, signal);
  }

  public override async deleteFolderAsync(request: DeleteFolderRequest, signal: AbortSignal = Resources.neverCancelled): Promise<DeleteFolderResult> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return await this.runInFolderAsync(store, request.folder, FolderUse.Store, false, Resources.formatDeleteWork(request.folder.path), async (stopped, hold) => {
      if (hold === FolderHold.Unknown)
        return new DeleteFolderResult(DeleteFolderOutcome.HeldUp);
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
    return await this.runInFolderAsync(store, request.folder, FolderUse.Changes, true, Resources.formatRestoreWork(request.folder.path), async (_, hold) =>
      hold === FolderHold.Unknown ? new FinishRestoreResult(FinishRestoreOutcome.HeldUp, [], [])
        : await this.runner.finishStoppedAsync(store, request.folder.identity, request.folder.path), signal);
  }

  public override async listAsync(request: ListRequest, signal: AbortSignal = Resources.neverCancelled): Promise<CheckpointList> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    return new CheckpointList(await this.runInFolderAsync(store, request.folder, FolderUse.Store, false, null, async (stopped, hold) => {
      if (hold !== FolderHold.Unknown)
        await this.runner.recoverAsync(store, request.folder.identity, request.folder.path);
      return await this.lister.listAsync(store, stopped);
    }, signal));
  }

  public override async previewRestoreAsync(request: PreviewRequest, signal: AbortSignal = Resources.neverCancelled): Promise<PreviewResult> {
    if (this.home.isWithin(request.folder.path))
      return new PreviewResult(PreviewOutcome.HomeFolder, null);
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    const planned = await this.runInFolderAsync(store, request.folder, FolderUse.Reads, false, null, async (stopped, hold) => {
      if (await this.isHeldAsync(store, request.folder, hold))
        return NoPlan.HeldUp;
      if (hold === FolderHold.Missing)
        return NoPlan.FolderMissing;
      return await this.planner.previewAsync(store, request.folder, request.checkpoint, request.paths, stopped);
    }, signal);
    return planned instanceof NoPlan ? new PreviewResult(planned.preview, null) : new PreviewResult(PreviewOutcome.Planned, planned.plan);
  }

  public override async readAsync(request: ReadRequest, signal: AbortSignal = Resources.neverCancelled): Promise<ReadResult> {
    const store = new FolderStore(this.moduleFolder, request.folder.identity);
    const isWithFolder = !Object.isNull(request.against) && Object.isNull(request.against.checkpoint);
    return await this.runInFolderAsync(store, request.folder, isWithFolder ? FolderUse.Reads : FolderUse.Store, false, null, async (stopped, hold) => {
      if (hold !== FolderHold.Unknown)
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
    return await this.runInFolderAsync(store, request.folder, FolderUse.Changes, true, Resources.formatRestoreWork(request.folder.path), async (stopped, hold) => {
      if (await this.isHeldAsync(store, request.folder, hold))
        return new RestoreResult(RestoreOutcome.HeldUp, null, null);
      if (hold === FolderHold.Missing)
        return new RestoreResult(RestoreOutcome.FolderMissing, null, null);
      return await this.runner.restoreAsync(store, request, stopped);
    }, signal);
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
    return await this.enterAsync(store, identity, writes, stopped => this.runAloneAsync(store, identity, work, operation, stopped), signal);
  }

  // Runs a call that uses a folder. The calls of one identity run one at a time, in the order they came. Those of all identities of one folder,
  // whatever name they give it, share it while they only read it, and one that changes it has it alone, as a checkpoint made meanwhile would
  // hold a half-done restore. A restore that stopped in the folder under another identity is ended before; the operation is told whether one still holds the folder.
  // The path may lead to another folder once its turn came, by a link that changed or a folder that took its place, and then it waits for that one.
  private async runInFolderAsync<T>(store: FolderStore, folder: FolderReference, use: FolderUse, writes: boolean, work: string | null,
    operation: (signal: AbortSignal, hold: FolderHold) => Promise<T>, signal: AbortSignal): Promise<T> {
    return await this.enterAsync(store, folder.identity, writes, async stopped => {
      const hasOwn = await this.runner.isStoppedAsync(store);
      if (use === FolderUse.Store && !hasOwn)
        return await this.runAloneAsync(store, folder.identity, work, t => operation(t, FolderHold.Free), stopped);
      for (let isShared = use === FolderUse.Reads && !hasOwn; ; isShared = false) {
        const place = await this.placeOfAsync(folder, stopped);
        if (Object.isUndefined(place))
          return await this.runAloneAsync(store, folder.identity, work, t => operation(t, FolderHold.Unknown), stopped);
        const key = CheckpointsHost.keyOf(folder, place);
        const turnAsync = async (): Promise<FolderAnswer<T> | null> => {
          const others = await this.findOthersAsync(folder, place, stopped);
          if (isShared && !Object.isUndefined(others) && others.length > 0)
            return null;
          const hold = await this.endOthersAsync(others, place, stopped);
          return await this.runAloneAsync(store, folder.identity, work, async t => {
            const now = await this.placeOfAsync(folder, t);
            if (Object.isUndefined(now))
              return new FolderAnswer(await operation(t, FolderHold.Unknown));
            return CheckpointsHost.keyOf(folder, now) === key ? new FolderAnswer(await operation(t, hold)) : null;
          }, stopped);
        };
        const answer = await (isShared ? this.folders.shareAsync(key, turnAsync, stopped) : this.folders.runAsync(key, turnAsync, stopped));
        if (!Object.isNull(answer))
          return answer.value;
      }
    }, signal);
  }

  // A capture that failed asks Git for its version once more: an app can tell the person that Git doesn't start, and any other failure
  // stays the error it was.
  private async answerFailedAsync(error: unknown, identity: string, signal: AbortSignal): Promise<CaptureResult> {
    if (signal.aborted)
      throw error;
    const reason = await this.git.startOnceAsync(this.moduleFolder, signal).then(() => null, (t: unknown) => Failures.messageOf(t));
    signal.throwIfAborted();
    if (Object.isNull(reason))
      throw error;
    this.log.write(Resources.formatGitUnavailable(identity, Failures.kindOf(error), reason));
    return new CaptureResult(CaptureOutcome.GitUnavailable, null, null, null);
  }

  // Whether a restore that stopped, or may have, holds a folder up, of another identity or its own, which it first tries to end. What reads the
  // folder to keep it or to plan by it, or changes it, asks this first, as the folder may be half restored.
  private async isHeldAsync(store: FolderStore, folder: FolderReference, hold: FolderHold): Promise<boolean> {
    return hold === FolderHold.Held || hold === FolderHold.Unknown || !await this.runner.recoverAsync(store, folder.identity, folder.path);
  }

  // Undefined when the system can't tell which folder the path leads to, or whether there is one.
  private async placeOfAsync(folder: FolderReference, signal: AbortSignal): Promise<FolderPlace | null | undefined> {
    return await this.unlessUnknownAsync(folder, signal, () => StoppedRestores.placeOfAsync(folder.path));
  }

  // Looks something up about a folder, and gives undefined when that fails. A folder that never answers still ends the call.
  private async unlessUnknownAsync<T>(folder: FolderReference, signal: AbortSignal, lookUpAsync: () => Promise<T>): Promise<T | undefined> {
    return await Failures.recoverAsync(this.limit.runAsync(folder.path, signal, lookUpAsync), t => {
      if (signal.aborted || t instanceof FolderWalkStalledException)
        return false;
      this.log.write(Resources.formatHoldUnknown(folder.identity, Failures.kindOf(t)));
      return true;
    }, undefined);
  }

  private static keyOf(folder: FolderReference, place: FolderPlace | null): string {
    return place?.id ?? path.resolve(folder.path);
  }

  private async findOthersAsync(folder: FolderReference, place: FolderPlace | null, signal: AbortSignal): Promise<readonly FolderStore[] | undefined> {
    return Object.isNull(place) ? [] : await this.unlessUnknownAsync(folder, signal, () => this.stopped.findAsync(place, folder.identity));
  }

  private async endOthersAsync(others: readonly FolderStore[] | undefined, place: FolderPlace | null, signal: AbortSignal): Promise<FolderHold> {
    if (Object.isNull(place))
      return FolderHold.Missing;
    if (Object.isUndefined(others))
      return FolderHold.Unknown;
    let hold = FolderHold.Free;
    for (const other of others)
      if (!await this.endOtherAsync(other, place.path, signal))
        hold = FolderHold.Held;
    return hold;
  }

  private async endOtherAsync(other: FolderStore, folder: string, signal: AbortSignal): Promise<boolean> {
    try {
      return await this.schedule.runAsync(other, other.identity, true, () =>
        this.runAloneAsync(other, other.identity, null, () => this.runner.recoverAsync(other, other.identity, folder), signal));
    }
    catch (error) {
      this.log.write(Resources.formatRestoreNotEnded(other.identity, Failures.messageOf(error)));
      return false;
    }
  }

  private async enterAsync<T>(store: FolderStore, identity: string, writes: boolean, operation: (stopped: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
    const stopped = this.stoppedSignalOf(signal);
    this.notPutBack.handOver(identity);
    return await this.trackAsync(this.schedule.runAsync(store, identity, writes, () => this.order.runAsync(identity, () => operation(stopped), stopped)));
  }

  private async runAloneAsync<T>(store: FolderStore, identity: string, work: string | null, operation: (signal: AbortSignal) => Promise<T>, stopped: AbortSignal): Promise<T> {
    return await this.queue.runAsync(identity, async () => {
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
    }, stopped);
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
