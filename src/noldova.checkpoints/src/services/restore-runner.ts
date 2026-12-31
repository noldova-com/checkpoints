/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { randomBytes } from "node:crypto";

import "@noldova/context.core";
import {
  CaptureOutcome,
  DeleteFolderOutcome,
  DeleteFolderResult,
  FilesNotPutBackEvent,
  FinishRestoreOutcome,
  FinishRestoreResult,
  PathKind,
  RestoreAction,
  RestoreHeldUpEvent,
  RestoreOutcome,
  RestoreResult,
  RestoredEvent,
  type Checkpoint,
  type FilesNotPutBack,
  type FolderReference,
  type RestorePlan,
  type RestoreRequest
} from "@noldova/checkpoints.protocol";
import type { EventChannel, IModuleLog } from "@noldova/desktop.runtime";

import { RestoreFolderChangedException } from "../exceptions/restore-folder-changed.exception.ts";
import { StoreException } from "../exceptions/store.exception.ts";
import { DepthOrder } from "../models/depth-order.ts";
import { FinishedRestore } from "../models/finished-restore.ts";
import { FolderIndex } from "../models/folder-index.ts";
import type { FolderStore } from "../models/folder-store.ts";
import type { IndexEntry } from "../models/index-entry.ts";
import { JournalRecordType } from "../models/journal-record-type.ts";
import { JournalRecord } from "../models/journal-record.ts";
import { NoPlan } from "../models/no-plan.ts";
import type { PlannedRestore } from "../models/planned-restore.ts";
import { RestoreRun } from "../models/restore-run.ts";
import { RestoreScript } from "../models/restore-script.ts";
import { ScriptStep } from "../models/script-step.ts";
import { SideFile } from "../models/side-file.ts";
import { SideFolder } from "../models/side-folder.ts";
import { StagedBlob } from "../models/staged-blob.ts";
import { Resources } from "../resources.ts";
import type { BlobStager } from "./blob-stager.ts";
import type { CheckpointCapture } from "./checkpoint-capture.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import type { FolderLimit } from "./folder-limit.ts";
import type { FreeSpace } from "./free-space.ts";
import type { NotPutBackReport } from "./not-put-back-report.ts";
import { PathGuard } from "./path-guard.ts";
import { RelativePath } from "./relative-path.ts";
import { RestoreScope } from "./restore-scope.ts";
import { RestoreApplier } from "./restore-applier.ts";
import type { RestoreJournal } from "./restore-journal.ts";
import { RestoreLeftovers } from "./restore-leftovers.ts";
import { RestoreMark } from "./restore-mark.ts";
import { RestorePaths } from "./restore-paths.ts";
import type { RestorePlanner } from "./restore-planner.ts";
import type { RestoreRollback } from "./restore-rollback.ts";
import { StoreFile } from "./store-file.ts";

export class RestoreRunner {
  private readonly applier: RestoreApplier;
  private readonly capture: CheckpointCapture;
  private readonly hasRoomAsync: typeof FreeSpace.hasRoomAsync;
  private readonly heldUp: EventChannel;
  private readonly journals: (file: string) => RestoreJournal;
  private readonly limit: FolderLimit;
  private readonly log: IModuleLog;
  private readonly notPutBack: NotPutBackReport;
  private readonly planner: RestorePlanner;
  private readonly restored: EventChannel;
  private readonly rollback: RestoreRollback;
  private readonly running: Set<string> = new Set();
  private readonly stager: BlobStager;

  public constructor(
    planner: RestorePlanner,
    capture: CheckpointCapture,
    stager: BlobStager,
    applier: RestoreApplier,
    rollback: RestoreRollback,
    restored: EventChannel,
    heldUp: EventChannel,
    notPutBack: NotPutBackReport,
    log: IModuleLog,
    journals: (file: string) => RestoreJournal,
    hasRoomAsync: typeof FreeSpace.hasRoomAsync,
    limit: FolderLimit) {
    this.applier = applier;
    this.capture = capture;
    this.hasRoomAsync = hasRoomAsync;
    this.heldUp = heldUp;
    this.journals = journals;
    this.limit = limit;
    this.log = log;
    this.notPutBack = notPutBack;
    this.planner = planner;
    this.restored = restored;
    this.rollback = rollback;
    this.stager = stager;
  }

  public async restoreAsync(store: FolderStore, request: RestoreRequest, signal: AbortSignal): Promise<RestoreResult> {
    this.running.add(store.folder);
    try {
      return await this.restoreAloneAsync(store, request, signal);
    }
    finally {
      this.running.delete(store.folder);
    }
  }

  private async restoreAloneAsync(store: FolderStore, request: RestoreRequest, signal: AbortSignal): Promise<RestoreResult> {
    if (!await this.recoverAsync(store, request.folder.identity, request.folder.path))
      return new RestoreResult(RestoreOutcome.HeldUp, null, null);
    const planned = await this.planner.planAsync(store, request.folder, request.plan.checkpoint, request.plan.paths, signal);
    if (planned instanceof NoPlan)
      return new RestoreResult(planned.restore, null, null);
    if (planned.plan.state !== request.plan.state)
      return new RestoreResult(RestoreOutcome.MovedOn, null, null);
    if (!await this.limit.runAsync(request.folder.path, signal, () =>
      this.hasRoomAsync(request.folder.path, store.folder, planned.plan.bytesToWrite, planned.plan.spaceNeeded - planned.plan.bytesToWrite)))
      return new RestoreResult(RestoreOutcome.LowDiskSpace, null, null);

    const scope = RestoreScope.narrow(planned.plan.paths, planned.record.paths);
    const captured = await this.capture.captureAsync(store, request.folder.path, Resources.beforeRestoreLabel, planned.record.checkpoint.mode, null, signal,
      Object.isNull(scope) ? null : [...new Set([...scope, ...planned.changes.map(t => t.path)])]);
    if (captured.outcome === CaptureOutcome.LowDiskSpace)
      return new RestoreResult(RestoreOutcome.LowDiskSpace, null, null);
    if (captured.outcome === CaptureOutcome.TooLarge)
      return new RestoreResult(RestoreOutcome.TooLarge, null, null, captured.contentSize, captured.contentLimit);
    if (Object.isNull(captured.checkpoint))
      return new RestoreResult(RestoreOutcome.FolderMissing, null, null);
    const before = captured.checkpoint;
    const index = await RestoreRunner.readIndexAsync(store);
    if (!RestoreRunner.matchesBefore(planned, before, index))
      return new RestoreResult(RestoreOutcome.MovedOn, null, null);

    signal.throwIfAborted();
    const script = RestoreRunner.scriptOf(planned, before);
    const journal = this.journals(store.restoreFile);
    await journal.createAsync(script);
    const run = new RestoreRun(store, request.folder.path, script, journal, new PathGuard(request.folder.path, script.folders), index);
    let isIn = false;
    let elsewhere: JournalRecord | null = null;
    try {
      await run.guard.checkFolderAsync("");
      await DiskFiles.promises.mkdir(run.locationOf(script.staging));
      isIn = true;
      elsewhere = await RestoreRunner.findElsewhereAsync(run, before);
      if (!Object.isNull(elsewhere)) {
        await journal.appendAsync(elsewhere);
        throw new RestoreFolderChangedException(script.staging, "");
      }
      await run.guard.checkFolderAsync("");
      await this.stager.stageAsync(store, script.steps.filter(t => !Object.isNull(t.stage)).map(t =>
        new StagedBlob(t.readObjectId(), run.locationOf(t.readStage()), t.readKind(), t.linkKind)));
      await run.guard.checkFolderAsync("");
      await journal.appendAsync(JournalRecord.applying(await RestoreMark.writeAsync(run)));
    }
    catch (error) {
      this.log.write(Resources.formatRestoreFailed(request.folder.identity, Failures.messageOf(error)));
      const discarded = await this.endPreparedAsync(run, request.folder.identity, isIn, elsewhere);
      if (discarded.outcome === RestoreOutcome.MovedOn || discarded.outcome === RestoreOutcome.FolderMissing)
        return new RestoreResult(discarded.outcome, null, null);
      return discarded.isClosed ? new RestoreResult(RestoreOutcome.RolledBack, before, null, null, null, null, discarded.notPutBack)
        : new RestoreResult(RestoreOutcome.HeldUp, null, null);
    }
    const finished = await this.finishAsync(run, request.folder.identity, journal.records);
    const undo = request.withUndo && finished.outcome.isRestored ? await this.planUndoAsync(store, request.folder, before, planned, signal) : null;
    return new RestoreResult(finished.outcome, finished.outcome === RestoreOutcome.HeldUp ? null : before, finished.recovered, null, null, undo, finished.notPutBack);
  }

  // Whether the store's journal still has a folder's files to put right, told without the folder: a restore that had begun to
  // change it, or a journal that can't be read.
  public async isHeldUpAsync(store: FolderStore): Promise<boolean> {
    const reading = await this.journals(store.restoreFile).readAsync();
    return !Object.isNull(reading) && (Object.isNull(reading.script) || reading.records.some(t => t.type === JournalRecordType.Applying));
  }

  // Whether a restore of the folder stopped partway, also before it began to change the folder, told without the folder. It is asked
  // for outside the folder's turn, so it changes nothing. One that is running now hasn't stopped, so that is asked for both before and after.
  public async isStoppedAsync(store: FolderStore): Promise<boolean> {
    const isRunning = this.running.has(store.folder);
    return await this.journals(store.restoreFile).existsAsync() && !isRunning && !this.running.has(store.folder);
  }

  // Finishes or undoes a stopped restore because the caller asks for it, and tells how that ended.
  public async finishStoppedAsync(store: FolderStore, identity: string, folder: string): Promise<FinishRestoreResult> {
    const reading = await this.journals(store.restoreFile).readAsync();
    if (Object.isNull(reading))
      return new FinishRestoreResult(FinishRestoreOutcome.NoRestore, [], []);
    const script = reading.script;
    if (!Object.isNull(script) && !await this.isIndexReadableAsync(store, identity))
      return new FinishRestoreResult(FinishRestoreOutcome.RecordUnreadable, [], []);
    const finished = await this.endAsync(store, identity, folder);
    if (Object.isNull(script))
      return new FinishRestoreResult(FinishRestoreOutcome.RecordUnreadable, [], []);
    if (finished.isClosed) {
      await this.journals(store.restoreFile).removeAsync();
      return new FinishRestoreResult(finished.outcome.isRestored ? FinishRestoreOutcome.Restored : FinishRestoreOutcome.RolledBack, [], finished.notPutBack);
    }
    if (finished.paths.length === 0)
      return new FinishRestoreResult(RestorePaths.isFolder(await RestorePaths.lstatAsync(folder)) ? FinishRestoreOutcome.OtherFolder : FinishRestoreOutcome.FolderMissing, [], []);
    const isOwnFolder = finished.paths.every(t => t === script.staging);
    return new FinishRestoreResult(isOwnFolder ? FinishRestoreOutcome.CleanupHeldUp : FinishRestoreOutcome.HeldUp, finished.paths, finished.notPutBack);
  }

  // Ends a stopped restore, or gives it up when that can't be done, for whatever reason, so its journal can go: moves what it had moved
  // aside out beside the person's files first, with what is gone of it written anew, and names it. The answer is what the delete tells
  // once the store is gone, or HeldUp when that fails, and then the journal must stay. When the journal can't be read, nothing is moved,
  // and the answer names each folder that may be the restore's own. Its own folder may stay behind while another program uses it, as
  // then it holds nothing of anyone's. A folder that is gone, or another one, isn't touched.
  public async giveUpAsync(store: FolderStore, identity: string, folder: string): Promise<DeleteFolderResult> {
    const finished = await this.endAsync(store, identity, folder).catch((error: unknown) => {
      this.log.write(Resources.formatRestoreNotEnded(identity, Failures.messageOf(error)));
      return FinishedRestore.HeldUp;
    });
    if (finished.isClosed)
      return new DeleteFolderResult(DeleteFolderOutcome.Deleted, finished.notPutBack);
    const journal = this.journals(store.restoreFile);
    const reading = await journal.readAsync();
    if (Object.isNull(reading) || Object.isNull(reading.script))
      return await this.nameOwnFoldersAsync(identity, folder);
    const change = await RestoreMark.changeAsync(folder, reading.script, reading.records);
    const script = Object.isNull(change) ? reading.script : reading.script.onDevice(change);
    const run = new RestoreRun(store, folder, script, journal, new PathGuard(folder, script.folders), new Map());
    try {
      await run.guard.checkFolderAsync("");
      if (!Object.isNull(change))
        await journal.replaceAsync(reading.records.map(t => t.onDevice(change)));
      await this.rollback.keepMissingAsync(run, journal.records);
      await RestoreLeftovers.rescueAsync(run, reading.records.some(t => t.type === JournalRecordType.Applying));
    }
    catch (error) {
      if (error instanceof RestoreFolderChangedException && error.folder === "")
        return new DeleteFolderResult(DeleteFolderOutcome.Deleted);
      this.log.write(Resources.formatRescueFailed(identity, Failures.messageOf(error)));
      return new DeleteFolderResult(DeleteFolderOutcome.HeldUp);
    }
    await RestoreLeftovers.removeOwnAsync(run).catch((error: unknown) => this.log.write(Resources.formatCleanupFailed(identity, Failures.messageOf(error))));
    return new DeleteFolderResult(DeleteFolderOutcome.Deleted, await this.tellAsync(run, identity));
  }

  private async nameOwnFoldersAsync(identity: string, folder: string): Promise<DeleteFolderResult> {
    try {
      return new DeleteFolderResult(DeleteFolderOutcome.Deleted, [], await RestoreLeftovers.ownFoldersAsync(folder));
    }
    catch (error) {
      this.log.write(Resources.formatRescueFailed(identity, Failures.messageOf(error)));
      return new DeleteFolderResult(DeleteFolderOutcome.HeldUp);
    }
  }

  public async recoverAsync(store: FolderStore, identity: string, folder: string): Promise<boolean> {
    return (await this.endAsync(store, identity, folder)).isClosed;
  }

  private async endAsync(store: FolderStore, identity: string, folder: string): Promise<FinishedRestore> {
    const journal = this.journals(store.restoreFile);
    const reading = await journal.readAsync();
    if (Object.isNull(reading))
      return FinishedRestore.None;
    if (Object.isNull(reading.script)) {
      this.log.write(Resources.formatJournalUnreadable(identity));
      this.heldUp.publish(new RestoreHeldUpEvent(identity, []).toJson());
      return FinishedRestore.HeldUp;
    }
    const elsewhere = reading.records.find(t => t.type === JournalRecordType.Elsewhere);
    if (!Object.isUndefined(elsewhere)) {
      const stopped = new RestoreRun(store, folder, reading.script, journal, new PathGuard(folder, reading.script.folders), new Map());
      return await this.endElsewhereAsync(stopped, identity, elsewhere);
    }
    const change = await RestoreMark.changeAsync(folder, reading.script, reading.records);
    if (!Object.isNull(change)) {
      this.log.write(Resources.formatDriveRenumbered(identity));
      await StoreFile.writeAsync(store.indexFile, (await RestoreRunner.readFolderIndexAsync(store)).onDevice(change).toJson());
      await journal.replaceAsync(reading.records.map(t => t.onDevice(change)));
    }
    const script = Object.isNull(change) ? reading.script : reading.script.onDevice(change);
    const run = new RestoreRun(store, folder, script, journal, new PathGuard(folder, script.folders), await RestoreRunner.readIndexAsync(store));
    if (!await this.isInPlaceAsync(run, identity))
      return FinishedRestore.HeldUp;
    if (!reading.records.some(t => t.type === JournalRecordType.Applying))
      return await this.discardAsync(run, identity);
    return await this.finishAsync(run, identity, journal.records);
  }

  // Whether the folder a restore is changing is there and still the same one. While it is gone, moved or on a drive that isn't
  // connected, nothing is changed, the journal neither, so the restore goes on from where it stopped once the folder is back.
  private async isInPlaceAsync(run: RestoreRun, identity: string): Promise<boolean> {
    try {
      await run.guard.checkFolderAsync("");
      return true;
    }
    catch (error) {
      this.log.write(Resources.formatRestoreWaits(identity, Failures.messageOf(error)));
      this.heldUp.publish(new RestoreHeldUpEvent(identity, []).toJson());
      return false;
    }
  }

  // Removes the journal of a restore that ended, but only while its folder is there: in a folder that is gone, what a restore put
  // there or moved aside looks removed though it isn't. The answer names what the restore couldn't put in its place, and an
  // event tells the same before the journal goes, as a stop could keep the answer from its caller: a stop in between tells it again.
  private async closeAsync(run: RestoreRun, identity: string, outcome: RestoreOutcome, recovered: Checkpoint | null): Promise<FinishedRestore> {
    if (!await this.isInPlaceAsync(run, identity))
      return FinishedRestore.HeldUp;
    const kept = await this.tellAsync(run, identity);
    await run.journal.removeAsync();
    if (outcome === RestoreOutcome.Restored)
      this.restored.publish(new RestoredEvent(identity, run.script.checkpoint, run.script.before).toJson());
    return new FinishedRestore(outcome, recovered, true, kept);
  }

  private async tellAsync(run: RestoreRun, identity: string): Promise<readonly FilesNotPutBack[]> {
    const kept = await RestoreLeftovers.listAsync(run);
    if (kept.length > 0)
      await this.notPutBack.tellAsync(new FilesNotPutBackEvent(identity, kept));
    return kept;
  }

  // Undoing a restore puts back, from the checkpoint taken before it, only the paths it changed, as the rest is as that
  // checkpoint has it, so the plan walks and lists only those paths. A plan that fails gives no undo rather than failing
  // the restore that has finished.
  private async planUndoAsync(store: FolderStore, folder: FolderReference, before: Checkpoint, planned: PlannedRestore, signal: AbortSignal): Promise<RestorePlan | null> {
    try {
      const undo = await this.planner.planAsync(store, folder, before.id, planned.plan.steps.map(t => t.path), signal);
      return undo instanceof NoPlan ? null : undo.plan;
    }
    catch (error) {
      this.log.write(Resources.formatUndoNotPlanned(folder.identity, Failures.messageOf(error)));
      return null;
    }
  }

  private async finishAsync(run: RestoreRun, identity: string, records: readonly JournalRecord[]): Promise<FinishedRestore> {
    let read = records;
    if (!read.some(t => t.type === JournalRecordType.RollingBack) && !read.some(t => t.type === JournalRecordType.Cleaning)) {
      try {
        await this.applier.applyAsync(run, read);
        await RestoreApplier.flushAsync(run);
        await run.journal.appendAsync(JournalRecord.Cleaning);
      }
      catch (error) {
        this.log.write(Resources.formatRestoreFailed(identity, Failures.messageOf(error)));
      }
      read = run.journal.records;
    }
    if (!await this.isInPlaceAsync(run, identity))
      return FinishedRestore.HeldUp;
    if (!read.some(t => t.type === JournalRecordType.RollingBack) && read.some(t => t.type === JournalRecordType.Cleaning)) {
      const cleaned = await this.cleanUpAsync(run, identity, read);
      if (!Object.isNull(cleaned))
        return cleaned;
    }
    const failed = await this.rollback.rollBackAsync(run, read);
    if (failed.length === 0)
      return await this.closeAsync(run, identity, RestoreOutcome.RolledBack, null);
    this.heldUp.publish(new RestoreHeldUpEvent(identity, failed).toJson());
    return new FinishedRestore(RestoreOutcome.HeldUp, null, false, [], failed);
  }

  private async cleanUpAsync(run: RestoreRun, identity: string, records: readonly JournalRecord[]): Promise<FinishedRestore | null> {
    let recovered: Checkpoint | null = null;
    try {
      const changed = await this.applier.findChangedAsync(run);
      if (Object.isNull(changed)) {
        this.log.write(Resources.formatRestoreFailed(identity, Resources.repositoryReason));
        return null;
      }
      if (changed.length > 0)
        recovered = await this.capture.captureMovedAsync(run.store, changed, Resources.recoveredLabel, await this.keepingIdAsync(run, records));
      await this.applier.removeAsideAsync(run);
    }
    catch (error) {
      this.log.write(Resources.formatCleanupFailed(identity, Failures.messageOf(error)));
      this.heldUp.publish(new RestoreHeldUpEvent(identity, [run.script.staging]).toJson());
      return new FinishedRestore(RestoreOutcome.Restored, recovered, false, await RestoreLeftovers.listAsync(run), [run.script.staging]);
    }
    return await this.closeAsync(run, identity, RestoreOutcome.Restored, recovered);
  }

  private async keepingIdAsync(run: RestoreRun, records: readonly JournalRecord[]): Promise<string> {
    const keeping = records.find(t => t.type === JournalRecordType.Keeping);
    if (!Object.isUndefined(keeping))
      return keeping.readCheckpoint();
    const id = await this.capture.newIdAsync(run.store);
    await run.journal.appendAsync(JournalRecord.keeping(id));
    return id;
  }

  // The record of where a restore's own folder was just made, when another folder had taken the restored one's place before; null when it is in
  // the restored one, or may be. Another folder that is newer than the checkpoint taken before the restore may be a copy of the restored one, made
  // since, with the restore's own folder in it, so only an older one counts.
  private static async findElsewhereAsync(run: RestoreRun, before: Checkpoint): Promise<JournalRecord | null> {
    const folder = await RestorePaths.lstatAsync(run.folder);
    const own = await RestorePaths.folderIdAsync(run.locationOf(run.script.staging));
    if (Object.isNull(folder) || Object.isNull(own) || RestorePaths.fileIdOf(folder) === run.script.folders.get("") || folder.birthtimeMs >= BigInt(before.time.getTime()))
      return null;
    return JournalRecord.elsewhere(RestorePaths.fileIdOf(folder), own);
  }

  // Ends a restore that failed before it put anything in place. While the restored folder may hold the restore's own one, only that folder is
  // touched: another one under its path may be a copy with the same names. A folder that can't be read is told as held up too.
  private async endPreparedAsync(run: RestoreRun, identity: string, isIn: boolean, elsewhere: JournalRecord | null): Promise<FinishedRestore> {
    if (!Object.isNull(elsewhere) || (!isIn && await RestoreRunner.isOtherFolderAsync(run)))
      return await this.endElsewhereAsync(run, identity, elsewhere);
    return await this.isInPlaceAsync(run, identity) ? await this.discardAsync(run, identity) : FinishedRestore.HeldUp;
  }

  private static async isOtherFolderAsync(run: RestoreRun): Promise<boolean> {
    return await run.guard.checkFolderAsync("").then(() => false, (error: unknown) => error instanceof RestoreFolderChangedException);
  }

  // Ends a restore of which the restored folder holds nothing, and removes its own folder from the other one, if it was made there. When that can't
  // be done, or neither of the two folders is there now, the restore is held up and the next call tries again. With the restored folder back, its
  // calls go on, and the journal stays for when the other one is there again, until the next restore, or until the restore is finished or given up.
  private async endElsewhereAsync(run: RestoreRun, identity: string, elsewhere: JournalRecord | null): Promise<FinishedRestore> {
    const { staging } = run.script;
    try {
      const folder = await RestorePaths.folderIdAsync(run.folder);
      if (!Object.isNull(elsewhere) && folder === run.script.folders.get(""))
        return new FinishedRestore(RestoreOutcome.MovedOn, null, true, []);
      if (!Object.isNull(elsewhere))
        await RestorePaths.retryAsync(staging, async () => await RestoreRunner.removeElsewhereAsync(run, elsewhere));
      await run.journal.removeAsync();
      return new FinishedRestore(Object.isNull(folder) ? RestoreOutcome.FolderMissing : RestoreOutcome.MovedOn, null, true, []);
    }
    catch (error) {
      this.log.write(Resources.formatDiscardFailed(identity, Failures.messageOf(error)));
      this.heldUp.publish(new RestoreHeldUpEvent(identity, [staging]).toJson());
      return new FinishedRestore(RestoreOutcome.HeldUp, null, false, [], [staging]);
    }
  }

  // Removes the folder a record names, only while it is that one, in the other folder the record names, and nothing is in it. One that is gone from
  // there is done. Each try checks all of it, since either folder may have been replaced between two.
  private static async removeElsewhereAsync(run: RestoreRun, elsewhere: JournalRecord): Promise<void> {
    const { staging } = run.script;
    const location = run.locationOf(staging);
    if (await RestorePaths.folderIdAsync(run.folder) !== elsewhere.from)
      throw new RestoreFolderChangedException(staging, "");
    const own = await RestorePaths.lstatAsync(location);
    if (Object.isNull(own))
      return;
    if (RestorePaths.fileIdOf(own) !== elsewhere.fileId || !await RestorePaths.isEmptyFolderAsync(location))
      throw new RestoreFolderChangedException(staging, staging);
    await DiskFiles.promises.rmdir(location);
  }

  private async discardAsync(run: RestoreRun, identity: string): Promise<FinishedRestore> {
    try {
      await RestoreLeftovers.endAsync(run, false);
    }
    catch (error) {
      this.log.write(Resources.formatDiscardFailed(identity, Failures.messageOf(error)));
      this.heldUp.publish(new RestoreHeldUpEvent(identity, [run.script.staging]).toJson());
      return new FinishedRestore(RestoreOutcome.HeldUp, null, false, [], [run.script.staging]);
    }
    return await this.closeAsync(run, identity, RestoreOutcome.RolledBack, null);
  }

  private static matchesBefore(planned: PlannedRestore, before: Checkpoint, index: ReadonlyMap<string, IndexEntry>): boolean {
    for (const change of planned.changes) {
      const file = change.before;
      if (Object.isNull(file) || file instanceof SideFolder)
        continue;
      const entry = index.get(change.path);
      if (Object.isUndefined(entry) || entry.objectId !== file.objectId || entry.fileId !== file.fileId)
        return false;
    }
    const isWithin = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}${Resources.relativePathSeparator}`);
    return !before.unreadPaths.some(t => planned.changes.some(u => isWithin(u.path, t.path) || isWithin(t.path, u.path)));
  }

  // Whether the store's index can be read, which a finish compares with. A store that lost it can't finish or undo the restore.
  private async isIndexReadableAsync(store: FolderStore, identity: string): Promise<boolean> {
    return await Failures.recoverAsync(RestoreRunner.readFolderIndexAsync(store).then(() => true), t => {
      this.log.write(Resources.formatRestoreNotEnded(identity, Failures.messageOf(t)));
      return t instanceof StoreException || Failures.isAbsent(t);
    }, false);
  }

  private static async readIndexAsync(store: FolderStore): Promise<ReadonlyMap<string, IndexEntry>> {
    return new Map((await RestoreRunner.readFolderIndexAsync(store)).entries.map(t => [t.path, t]));
  }

  private static async readFolderIndexAsync(store: FolderStore): Promise<FolderIndex> {
    return StoreFile.parse(Resources.indexFile, await DiskFiles.promises.readFile(store.indexFile, Resources.utf8Encoding), t => FolderIndex.fromJson(t));
  }

  private static scriptOf(planned: PlannedRestore, before: Checkpoint): RestoreScript {
    const restoreId = randomBytes(Resources.restoreIdBytes).toString(Resources.hexEncoding);
    const staging = `${Resources.stagingPrefix}${restoreId}`;
    const walk = planned.walk;
    const steps = planned.plan.steps.map((t, u) => {
      const after = planned.changes[u]?.after ?? null;
      const stage = !Object.isNull(after) && after.kind !== PathKind.Folder ? RelativePath.join(staging, String(u)) : null;
      const aside = t.action === RestoreAction.Write ? null : RelativePath.join(staging, `${u}${Resources.asideSuffix}`);
      return new ScriptStep(u, t.path, t.action, stage, aside, after?.kind ?? null, after instanceof SideFile ? after.objectId : null, planned.record.linkKindOf(t.path));
    });
    const moved = new Set(steps.filter(t => !Object.isNull(t.aside)).map(t => t.path));

    const needed = new Set<string>();
    for (const step of steps.filter(t => !Object.isNull(t.kind))) {
      if (step.kind === PathKind.Folder)
        needed.add(step.path);
      for (let folder = RelativePath.parentOf(step.path); folder !== ""; folder = RelativePath.parentOf(folder))
        needed.add(folder);
    }
    const create = [...needed].filter(t => !walk.folderIds.has(t) || moved.has(t));

    const kept = new Set<string>();
    for (const stay of planned.plan.stays)
      for (let folder = stay.path; folder !== ""; folder = RelativePath.parentOf(folder))
        kept.add(folder);
    const scope = new RestoreScope(RestoreScope.narrow(planned.plan.paths, planned.record.paths));
    const remove = [...walk.folderIds.keys()].filter(t => t !== "" && planned.saved.entryOf(t)?.kind !== PathKind.Folder && !moved.has(t) && !kept.has(t)
      && scope.mayRemove(t, walk));

    const guarded = new Set<string>(["", ...remove]);
    for (const step of steps) {
      if (walk.folderIds.has(step.path))
        guarded.add(step.path);
      for (let folder = RelativePath.parentOf(step.path); folder !== ""; folder = RelativePath.parentOf(folder))
        guarded.add(folder);
    }
    const folders = new Map([...guarded].flatMap(t => {
      const fileId = walk.folderIds.get(t);
      return Object.isUndefined(fileId) ? [] : [[t, fileId] as const];
    }));
    return new RestoreScript(restoreId, planned.plan.checkpoint, before.id, steps, DepthOrder.ShallowestFirst.sort(create), DepthOrder.DeepestFirst.sort(remove), folders);
  }
}
