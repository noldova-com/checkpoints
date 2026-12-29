/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";
import type { IModuleLog } from "@noldova/desktop.runtime";

import type { FolderStore } from "../models/folder-store.ts";
import { HousekeepingRecord } from "../models/housekeeping-record.ts";
import { ObjectCounts } from "../models/object-counts.ts";
import { Resources } from "../resources.ts";
import { Clock } from "./clock.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import type { FreeSpace } from "./free-space.ts";
import type { GitRunner } from "./git-runner.ts";
import { PhaseTimes } from "./phase-times.ts";
import { StoreFile } from "./store-file.ts";

export class StoreHousekeeping {
  private readonly clock: Clock;
  private readonly git: GitRunner;
  private readonly log: IModuleLog;
  private readonly readFreeAsync: typeof FreeSpace.readAsync;

  public constructor(git: GitRunner, readFreeAsync: typeof FreeSpace.readAsync, log: IModuleLog, clock: Clock = Clock.system) {
    this.clock = clock;
    this.git = git;
    this.log = log;
    this.readFreeAsync = readFreeAsync;
  }

  public async runAsync(store: FolderStore, signal: AbortSignal): Promise<boolean> {
    if (!await Failures.recoverAsync(DiskFiles.promises.stat(store.gitFolder).then(t => t.isDirectory()), t => Failures.isAbsent(t), false))
      return false;
    const times = new PhaseTimes(this.clock);
    let outcome = Resources.failedOutcome;
    try {
      const ran = await this.runTimedAsync(store, signal, times);
      outcome = ran ? Resources.housekeepingDone : Resources.housekeepingLowSpace;
      return ran;
    }
    finally {
      this.log.write(Resources.formatHousekeepingTimes(store.identity, signal.aborted && outcome === Resources.failedOutcome ? Resources.stoppedOutcome : outcome, times.format()));
    }
  }

  private async runTimedAsync(store: FolderStore, signal: AbortSignal, times: PhaseTimes): Promise<boolean> {
    const record = await StoreFile.readAsync(store.housekeepingFile, t => HousekeepingRecord.fromJson(t)) ?? HousekeepingRecord.none;
    await this.git.stopStoreAsync(store, [Resources.fastImportCommand]);
    times.end(Resources.stopPhase);
    await this.removeTemporaryFilesAsync(store);
    times.end(Resources.temporaryFilesPhase);
    await StoreHousekeeping.removeReferenceLocksAsync(store);
    times.end(Resources.referenceLocksPhase);
    const counts = await this.countAsync(store, signal, times);
    const free = await this.readFreeAsync(store.folder);
    times.end(Resources.freeSpacePhase);
    if (free < Resources.spaceMargin + counts.size * Resources.bytesPerKibibyte)
      return false;

    await this.git.runLongAsync(store, Resources.packRefsCommand, Resources.packRefsArguments, signal);
    times.end(Resources.packRefsPhase);
    const time = this.clock.now();
    if (record.isFullPassDue(time) || record.isComparisonLeft(time)) {
      await this.git.stopStoreAsync(store);
      times.end(Resources.stopPhase);
      const size = counts.packSize + await StoreHousekeeping.measureLooseAsync(store, signal);
      times.end(Resources.looseSizePhase);
      const repacked = !record.isComparisonWaiting(time) && record.hasGrown(size)
        ? await this.compareAsync(store, record, size, time, signal, times)
        : await this.repackAsync(store, record, time, signal, times);
      await this.git.runLongAsync(store, Resources.pruneCommand, [Resources.formatPruneArgument(Resources.unreachableExpiry)], signal);
      times.end(Resources.prunePhase);
      await this.removeCrashReportsAsync(store, time);
      times.end(Resources.crashReportsPhase);
      await StoreFile.writeAsync(store.housekeepingFile, repacked.withFullPass(this.clock.now()).toJson());
      times.end(Resources.recordPhase);
    }
    else if (counts.loose >= Resources.looseObjectLimit || counts.packs >= Resources.packLimit) {
      await this.git.stopStoreAsync(store);
      times.end(Resources.stopPhase);
      await this.git.runLongAsync(store, Resources.repackCommand, Resources.geometricRepackArguments, signal);
      times.end(Resources.geometricRepackPhase);
    }
    return true;
  }

  private async countAsync(store: FolderStore, signal: AbortSignal, times: PhaseTimes): Promise<ObjectCounts> {
    const counts = ObjectCounts.parse((await this.git.runAsync(store, Resources.countObjectsCommand, Resources.countObjectsArguments, "", signal))
      .toString(Resources.utf8Encoding));
    times.end(Resources.countObjectsPhase);
    return counts;
  }

  private async repackAsync(store: FolderStore, record: HousekeepingRecord, time: number, signal: AbortSignal, times: PhaseTimes): Promise<HousekeepingRecord> {
    await this.git.runLongAsync(store, Resources.repackCommand, Resources.formatCruftRepackArguments(Resources.unreachableExpiry), signal);
    times.end(Resources.cruftRepackPhase);
    return record.withoutComparison(time, record.comparedSize === 0 ? 0 : (await this.countAsync(store, signal, times)).size);
  }

  // Compares all the store's files again, which starts from the beginning each time: its try is written before it, so one the
  // app's end cuts off waits too, and one that is stopped waits long enough that all its tries take a small share of the time.
  // That it ended is written at once, with the size from before it, so a pass stopped after it doesn't compare again; the next
  // full pass takes the store's size then if that's less.
  private async compareAsync(store: FolderStore, record: HousekeepingRecord, size: number, time: number, signal: AbortSignal, times: PhaseTimes): Promise<HousekeepingRecord> {
    const began = this.clock.elapsed();
    await StoreFile.writeAsync(store.housekeepingFile, record.withComparisonTried(time, Resources.comparisonWait).toJson());
    try {
      await this.git.runLongAsync(store, Resources.repackCommand, Resources.formatComparingRepackArguments(Resources.unreachableExpiry), signal);
    }
    catch (error) {
      await StoreFile.writeAsync(store.housekeepingFile, record.withComparisonStopped(this.clock.now(), this.clock.elapsed() - began).toJson());
      throw error;
    }
    times.end(Resources.comparingRepackPhase);
    await StoreFile.writeAsync(store.housekeepingFile, record.withCompared(size).toJson());
    times.end(Resources.recordPhase);
    return record.withCompared((await this.countAsync(store, signal, times)).size);
  }

  private async removeTemporaryFilesAsync(store: FolderStore): Promise<void> {
    const folder = path.join(store.gitFolder, Resources.objectsFolder, Resources.packFolder);
    for (const name of await DiskFiles.promises.readdir(folder))
      if (Resources.temporaryPackPrefixes.some(t => name.startsWith(t)) || name.endsWith(Resources.keepSuffix))
        await DiskFiles.promises.rm(path.join(folder, name), { force: true, maxRetries: Resources.removeRetries, retryDelay: Resources.retryDelayMilliseconds });
  }

  /**
   * Removes the reference locks a Git command left when it was stopped, as Windows ends a process without its clean-up, so the pass's `pack-refs` doesn't
   * fail on them: a pass runs in the folder's queue once the store's fast-import has stopped, so no Git command of the store holds one.
   */
  private static async removeReferenceLocksAsync(store: FolderStore): Promise<void> {
    const locks = [path.join(store.gitFolder, Resources.packedRefsLockFile)];
    for (const entry of await DiskFiles.promises.readdir(path.join(store.gitFolder, Resources.refsFolder), { recursive: true, withFileTypes: true }))
      if (entry.isFile() && entry.name.endsWith(Resources.lockSuffix))
        locks.push(path.join(entry.parentPath, entry.name));
    for (const lock of locks)
      await DiskFiles.promises.rm(lock, { force: true, maxRetries: Resources.removeRetries, retryDelay: Resources.retryDelayMilliseconds });
  }

  // The lengths of the loose objects' files, in KiB. Git counts the space they take on the disk instead, which is 4 KiB for the
  // smallest one and on macOS at times a tenth more than a large one holds, while it counts a pack by its length.
  private static async measureLooseAsync(store: FolderStore, signal: AbortSignal): Promise<number> {
    const objects = path.join(store.gitFolder, Resources.objectsFolder);
    let bytes = 0;
    for (const folder of await DiskFiles.promises.readdir(objects)) {
      if (!Resources.looseFolderPattern.test(folder))
        continue;
      signal.throwIfAborted();
      const files = await DiskFiles.promises.readdir(path.join(objects, folder));
      const read = await Promise.all(files.filter(t => Resources.looseObjectPattern.test(t)).map(t => DiskFiles.promises.stat(path.join(objects, folder, t))));
      bytes += read.reduce((sum, t) => sum + t.size, 0);
    }
    return Math.floor(bytes / Resources.bytesPerKibibyte);
  }

  private async removeCrashReportsAsync(store: FolderStore, time: number): Promise<void> {
    for (const name of await DiskFiles.promises.readdir(store.gitFolder)) {
      if (!name.startsWith(Resources.fastImportCrashPrefix))
        continue;
      const report = path.join(store.gitFolder, name);
      if (time - (await DiskFiles.promises.stat(report)).mtimeMs >= Resources.unreachableAge)
        await DiskFiles.promises.rm(report, { force: true, maxRetries: Resources.removeRetries, retryDelay: Resources.retryDelayMilliseconds });
    }
  }
}
