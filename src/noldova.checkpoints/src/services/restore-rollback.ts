/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";
import type { link } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { PathKind } from "@noldova/checkpoints.protocol";
import type { IModuleLog } from "@noldova/desktop.runtime";

import { GitExitedException } from "../exceptions/git-exited.exception.ts";
import { RestoreFolderChangedException } from "../exceptions/restore-folder-changed.exception.ts";
import { RestorePathChangedException } from "../exceptions/restore-path-changed.exception.ts";
import { RestorePathOccupiedException } from "../exceptions/restore-path-occupied.exception.ts";
import { StagedFileMissingException } from "../exceptions/staged-file-missing.exception.ts";
import { StoreException } from "../exceptions/store.exception.ts";
import { JournalRecordType } from "../models/journal-record-type.ts";
import { JournalRecord } from "../models/journal-record.ts";
import type { LoadedCheckpoint } from "../models/loaded-checkpoint.ts";
import { RestoreRun } from "../models/restore-run.ts";
import type { ScriptStep } from "../models/script-step.ts";
import { SideFile } from "../models/side-file.ts";
import { StagedBlob } from "../models/staged-blob.ts";
import { StagedStep } from "../models/staged-step.ts";
import { Resources } from "../resources.ts";
import type { BlobStager } from "./blob-stager.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import { RelativePath } from "./relative-path.ts";
import { RestoreLeftovers } from "./restore-leftovers.ts";
import { RestorePaths } from "./restore-paths.ts";
import type { SideLoader } from "./side-loader.ts";

export class RestoreRollback {
  private readonly hardLinkAsync: typeof link;
  private readonly loader: SideLoader;
  private readonly log: IModuleLog;
  private readonly stager: BlobStager;

  public constructor(loader: SideLoader, stager: BlobStager, log: IModuleLog, hardLinkAsync: typeof link) {
    this.hardLinkAsync = hardLinkAsync;
    this.loader = loader;
    this.log = log;
    this.stager = stager;
  }

  public async rollBackAsync(run: RestoreRun, records: readonly JournalRecord[]): Promise<readonly string[]> {
    if (!records.some(t => t.type === JournalRecordType.RollingBack))
      await run.journal.appendAsync(JournalRecord.RollingBack);
    run.carryRenamed(records);
    const made = RestoreRun.madeFolders(records);
    const failed: string[] = [];
    const missing: ScriptStep[] = [];
    for (const record of records.filter(t => t.type === JournalRecordType.Made && !Object.isNull(t.path)))
      await this.attemptAsync(run, record.readPath(), failed, async () => {
        if (RestorePaths.isFolder(await RestorePaths.lstatAsync(run.locationOf(record.readPath()))))
          await run.guard.renewAsync(record.readPath());
      });
    for (const record of [...records].reverse()) {
      const at = record.path ?? run.script.steps[record.step ?? Resources.noStepIndex]?.path ?? "";
      await this.attemptAsync(run, at, failed, () =>
        this.unlessTakenAsync(run, at, failed, () => this.undoAsync(run, record, records, made, missing), RestoreRollback.asideOf(run, record)));
    }
    await this.restoreMissingAsync(run, missing, records, failed);
    if (failed.length === 0)
      await this.attemptAsync(run, run.script.staging, failed, () => RestoreLeftovers.endAsync(run, true));
    return [...new Set(failed)];
  }

  // Keeps, for a restore that is given up, each file it had moved aside that is gone since and isn't back at its own path either: written anew
  // from the checkpoint taken before the restore, as that goes too. One that checkpoint can't give any more is lost. What a finished restore
  // removed at its cleanup isn't gone, and a folder's files have steps of their own.
  public async keepMissingAsync(run: RestoreRun, records: readonly JournalRecord[]): Promise<void> {
    if (records.some(t => t.type === JournalRecordType.Cleaning) && !records.some(t => t.type === JournalRecordType.RollingBack))
      return;
    const gone: ScriptStep[] = [];
    for (const step of records.filter(t => t.type === JournalRecordType.Aside).map(t => run.script.stepAt(t.readStep())))
      if (!run.script.folders.has(step.path) && Object.isNull(await RestorePaths.lstatAsync(run.locationOf(step.readAside()))) && !await RestoreLeftovers.isKeptAsync(run, step.path))
        gone.push(step);
    if (gone.length === 0)
      return;
    const loaded = await this.unlessLostAsync(run, this.loadBeforeAsync(run));
    if (Object.isNull(loaded))
      return;
    for (const step of gone) {
      const blob = this.beforeOf(run, step, loaded);
      const there = await RestorePaths.lstatAsync(run.locationOf(step.path));
      if (Object.isNull(blob) || (!Object.isNull(there) && await RestorePaths.holdsAsync(run.locationOf(step.path), there, blob.objectId, blob.kind === PathKind.Link)))
        continue;
      if (!Object.isNull(await this.unlessLostAsync(run, this.stageAsync(run, [blob]))))
        await RestoreLeftovers.keepAnyAsync(run, step.path, blob.location);
    }
  }

  // What a read of the checkpoint gives, or null when it isn't in the store any more, whole. Any other failure may pass, so it stays one.
  private async unlessLostAsync<T>(run: RestoreRun, reading: Promise<T>): Promise<T | null> {
    try {
      return await reading;
    }
    catch (error) {
      if (error instanceof StoreException || error instanceof GitExitedException)
        return this.notStaged(run, error.message);
      throw error;
    }
  }

  private async attemptAsync(run: RestoreRun, at: string, failed: string[], undo: () => Promise<void>): Promise<void> {
    try {
      await undo();
    }
    catch (error) {
      this.log.write(Resources.formatUndoFailed(RestoreRollback.identityOf(run), at, Failures.messageOf(error)));
      failed.push(at);
    }
  }

  // Undoes a change unless someone has put something else at its path or on the way to it since: that stays, and what the undo would
  // have put there is kept beside it. After an undo failed at the path, above it or below it, what is there may be the restore's own,
  // which a later try removes, so then this one waits.
  private async unlessTakenAsync(run: RestoreRun, at: string, failed: readonly string[], undo: () => Promise<void>, item: string | null): Promise<void> {
    try {
      await undo();
    }
    catch (error) {
      const isTaken = error instanceof RestorePathOccupiedException || error instanceof RestorePathChangedException || error instanceof RestoreFolderChangedException;
      if (!isTaken || failed.some(t => RelativePath.isWithin(at, t) || RelativePath.isWithin(t, at)))
        throw error;
      await run.guard.checkFolderAsync("");
      this.log.write(Resources.formatUndoFailed(RestoreRollback.identityOf(run), at, error.message));
      if (!Object.isNull(item))
        await RestoreLeftovers.keepAnyAsync(run, at, item);
    }
  }

  private async undoAsync(run: RestoreRun, record: JournalRecord, records: readonly JournalRecord[], made: ReadonlyMap<string, string | null>, missing: ScriptStep[]): Promise<void> {
    if (record.type === JournalRecordType.Placing || record.type === JournalRecordType.Placed) {
      const step = run.script.stepAt(record.readStep());
      const location = run.locationOf(step.path);
      await RestorePaths.retryAsync(step.path, async () => {
        const there = await RestorePaths.lstatAsync(location);
        if (Object.isNull(there) || RestorePaths.fileIdOf(there) !== record.fileId)
          return;
        if (!await RestoreRollback.isAsPlacedAsync(run, step, record, there))
          throw new RestorePathChangedException(step.path);
        await run.guard.checkAsync(step.path);
        await DiskFiles.promises.unlink(location);
      });
    }
    else if (record.type === JournalRecordType.Renamed) {
      if (await RestoreRollback.isRenamedAsync(run, record, made))
        await RestorePaths.retryAsync(record.readPath(), async () => {
          await run.guard.checkFolderAsync(record.readPath());
          await DiskFiles.promises.rename(run.locationOf(record.readPath()), run.locationOf(record.readFrom()));
        });
    }
    else if (record.type === JournalRecordType.Created) {
      const target = run.locationOf(record.readPath());
      if (made.has(record.readPath()) && await RestorePaths.isEmptyFolderAsync(target) && await RestorePaths.hasExactNameAsync(target)) {
        const fileId = made.get(record.readPath()) ?? null;
        await RestorePaths.retryAsync(record.readPath(), async () => {
          await (Object.isNull(fileId) ? run.guard.checkAsync(record.readPath()) : run.guard.checkFolderAsync(record.readPath()));
          await DiskFiles.promises.rmdir(target);
        });
      }
    }
    else if (record.type === JournalRecordType.Removing) {
      const renamed = records.find(t => t.type === JournalRecordType.Renamed && t.readFrom() === record.readPath());
      const comesBack = !Object.isUndefined(renamed) && await RestoreRollback.isRenamedAsync(run, renamed, made);
      if (!comesBack && Object.isNull(await RestorePaths.lstatAsync(run.locationOf(record.readPath()))))
        await RestoreRollback.makeFolderAsync(run, record.readPath());
    }
    else if (record.type === JournalRecordType.Aside)
      await this.moveBackAsync(run, run.script.stepAt(record.readStep()), records, missing);
  }

  // Whether the folder a restore renamed is still there under its new name, so the rollback gives it its old one back.
  private static async isRenamedAsync(run: RestoreRun, record: JournalRecord, made: ReadonlyMap<string, string | null>): Promise<boolean> {
    const target = run.locationOf(record.readPath());
    return !made.has(record.readPath()) && RestorePaths.isFolder(await RestorePaths.lstatAsync(target)) && await RestorePaths.hasExactNameAsync(target);
  }

  private static asideOf(run: RestoreRun, record: JournalRecord): string | null {
    return record.type === JournalRecordType.Aside ? run.locationOf(run.script.stepAt(record.readStep()).readAside()) : null;
  }

  // Whether what the restore put in place still is only what the restore wrote: all of it, or a file's copy that a stop cut off,
  // which holds nothing, or the start of its staged item while that is there. No stop cuts a link off. Anything else is another program's change, which no checkpoint holds.
  private static async isAsPlacedAsync(run: RestoreRun, step: ScriptStep, record: JournalRecord, there: BigIntStats): Promise<boolean> {
    const location = run.locationOf(step.path);
    return await RestorePaths.holdsAsync(location, there, step.objectId, step.kind === PathKind.Link) ||
      (record.type === JournalRecordType.Placed && step.kind === PathKind.File && await RestorePaths.isCutOffCopyAsync(location, there, run.locationOf(step.readStage())));
  }

  private static identityOf(run: RestoreRun): string {
    return path.basename(run.store.folder);
  }

  private notStaged(run: RestoreRun, reason: string): null {
    this.log.write(Resources.formatMissingNotStaged(RestoreRollback.identityOf(run), reason));
    return null;
  }

  private static copyIdsOf(records: readonly JournalRecord[], type: JournalRecordType, step: number): readonly (string | null)[] {
    return records.filter(t => t.type === type && t.step === step).map(t => t.fileId);
  }

  private async placeBackAsync(run: RestoreRun, step: ScriptStep, from: string, type: JournalRecordType, records: readonly JournalRecord[]): Promise<void> {
    const moving = await RestorePaths.lstatAsync(from);
    if (Object.isNull(moving))
      throw new StagedFileMissingException(step.path);
    await RestorePaths.placeAsync(step.path, from, moving, run.locationOf(step.path), RestorePathOccupiedException,
      copy => run.journal.appendAsync(JournalRecord.ofFile(type, step.index, RestorePaths.fileIdOf(copy))),
      this.hardLinkAsync, RestoreRollback.copyIdsOf(records, type, step.index), () => run.checkAsync(step.path));
    await run.guard.checkAsync(step.path);
  }

  private static async makeFolderAsync(run: RestoreRun, relativePath: string): Promise<void> {
    await run.journal.appendAsync(JournalRecord.ofPath(JournalRecordType.Made, relativePath));
    await RestorePaths.retryAsync(relativePath, async () => {
      await run.guard.checkAsync(relativePath);
      await DiskFiles.promises.mkdir(run.locationOf(relativePath));
    });
    await run.guard.renewAsync(relativePath);
  }

  private async moveBackAsync(run: RestoreRun, step: ScriptStep, records: readonly JournalRecord[], missing: ScriptStep[]): Promise<void> {
    const aside = run.locationOf(step.readAside());
    const there = await RestorePaths.lstatAsync(run.locationOf(step.path));
    if (Object.isNull(await RestorePaths.lstatAsync(aside))) {
      if (await RestoreLeftovers.isKeptAsync(run, step.path))
        return;
      if (Object.isNull(there) && run.script.folders.has(step.path))
        await RestoreRollback.makeFolderAsync(run, step.path);
      else if (Object.isNull(there) || RestoreRollback.copyIdsOf(records, JournalRecordType.Made, step.index).includes(RestorePaths.fileIdOf(there)))
        missing.push(step);
      return;
    }
    await this.placeBackAsync(run, step, aside, JournalRecordType.Returned, records);
  }

  private async restoreMissingAsync(run: RestoreRun, missing: readonly ScriptStep[], records: readonly JournalRecord[], failed: string[]): Promise<void> {
    if (missing.length === 0)
      return;
    const staged = await this.stageMissingAsync(run, missing).catch((error: unknown) => this.notStaged(run, Failures.messageOf(error)));
    if (Object.isNull(staged)) {
      failed.push(...missing.map(t => t.path));
      return;
    }
    for (const { step, blob } of staged)
      await this.attemptAsync(run, step.path, failed, () =>
        this.unlessTakenAsync(run, step.path, failed, () => this.placeBackAsync(run, step, blob.location, JournalRecordType.Made, records), blob.location));
  }

  private async stageMissingAsync(run: RestoreRun, missing: readonly ScriptStep[]): Promise<readonly StagedStep[] | null> {
    const loaded = await this.loadBeforeAsync(run);
    if (Object.isNull(loaded))
      return null;
    const staged: StagedStep[] = [];
    for (const step of missing) {
      const blob = this.beforeOf(run, step, loaded);
      if (Object.isNull(blob))
        return null;
      staged.push(new StagedStep(step, blob));
    }
    await this.stageAsync(run, staged.map(t => t.blob));
    return staged;
  }

  private async loadBeforeAsync(run: RestoreRun): Promise<LoadedCheckpoint | null> {
    return await this.loader.loadCheckpointAsync(run.store, run.script.before, Resources.neverCancelled) ?? this.notStaged(run, Resources.beforeMissingReason);
  }

  // A file moved aside as the checkpoint taken before the restore has it, to be staged beside its moved-aside name.
  private beforeOf(run: RestoreRun, step: ScriptStep, { record, listing }: LoadedCheckpoint): StagedBlob | null {
    const file = listing.entryOf(step.path);
    return file instanceof SideFile
      ? new StagedBlob(file.objectId, run.locationOf(`${step.readAside()}${Resources.temporarySuffix}`), file.kind, record.linkKindOf(step.path))
      : this.notStaged(run, Resources.formatNoContentReason(step.path));
  }

  private async stageAsync(run: RestoreRun, blobs: readonly StagedBlob[]): Promise<void> {
    if (!RestorePaths.isFolder(await RestorePaths.lstatAsync(run.locationOf(run.script.staging)))) {
      await run.guard.checkAsync(run.script.staging);
      await DiskFiles.promises.mkdir(run.locationOf(run.script.staging));
      await run.guard.renewAsync(run.script.staging);
    }
    await run.guard.checkFolderAsync(run.script.staging);
    await Promise.all(blobs.map(t => DiskFiles.promises.rm(t.location, { force: true })));
    await this.stager.stageAsync(run.store, blobs, () => run.guard.checkFolderAsync(run.script.staging));
  }
}
