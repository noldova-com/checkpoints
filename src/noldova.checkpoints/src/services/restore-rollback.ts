/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";
import { mkdir, rename, rm, rmdir, unlink, type link } from "node:fs/promises";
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
import type { RestoreRun } from "../models/restore-run.ts";
import type { ScriptStep } from "../models/script-step.ts";
import { SideFile } from "../models/side-file.ts";
import { StagedBlob } from "../models/staged-blob.ts";
import { StagedStep } from "../models/staged-step.ts";
import { Resources } from "../resources.ts";
import type { BlobStager } from "./blob-stager.ts";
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
        this.unlessTakenAsync(run, at, failed, () => this.undoAsync(run, record, records, missing), RestoreRollback.asideOf(run, record)));
    }
    await this.restoreMissingAsync(run, missing, records, failed);
    if (failed.length === 0)
      await this.attemptAsync(run, run.script.staging, failed, () => RestoreLeftovers.endAsync(run, true));
    return [...new Set(failed)];
  }

  // Keeps, for a restore that is given up, each file it had moved aside that is gone since: written anew from the checkpoint taken before
  // the restore, as that goes too. One that checkpoint can't give any more is lost. What a finished restore removed at its cleanup isn't gone.
  public async keepMissingAsync(run: RestoreRun, records: readonly JournalRecord[]): Promise<void> {
    if (records.some(t => t.type === JournalRecordType.Cleaning) && !records.some(t => t.type === JournalRecordType.RollingBack))
      return;
    for (const step of records.filter(t => t.type === JournalRecordType.Aside).map(t => run.script.stepAt(t.readStep()))) {
      const there = await RestorePaths.lstatAsync(run.locationOf(step.path));
      const isMoved = !Object.isNull(await RestorePaths.lstatAsync(run.locationOf(step.readAside()))) || await RestoreLeftovers.isKeptAsync(run, step.path);
      if (isMoved || !RestoreRollback.isGone(run, step, records, there))
        continue;
      const staged = await this.stageMissingAsync(run, [step]).catch((error: unknown) => {
        if (error instanceof StoreException || error instanceof GitExitedException)
          return this.notStaged(run, error.message);
        throw error;
      });
      if (!Object.isNull(staged))
        for (const { blob } of staged)
          if (!await RestorePaths.holdsAsync(run.locationOf(step.path), blob.objectId, blob.kind === PathKind.Link))
            await RestoreLeftovers.keepAnyAsync(run, step.path, blob.location);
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

  private async undoAsync(run: RestoreRun, record: JournalRecord, records: readonly JournalRecord[], missing: ScriptStep[]): Promise<void> {
    if (record.type === JournalRecordType.Placing || record.type === JournalRecordType.Placed) {
      const step = run.script.stepAt(record.readStep());
      const there = await RestorePaths.lstatAsync(run.locationOf(step.path));
      if (!Object.isNull(there) && RestorePaths.fileIdOf(there) === record.fileId) {
        await run.guard.checkAsync(step.path);
        if (!await RestorePaths.retryAsync(step.path, () => RestoreRollback.isAsPlacedAsync(run, step, record, there)))
          throw new RestorePathChangedException(step.path);
        await RestorePaths.retryAsync(step.path, () => unlink(run.locationOf(step.path)));
      }
    }
    else if (record.type === JournalRecordType.Renamed) {
      const target = run.locationOf(record.readPath());
      if (RestorePaths.isFolder(await RestorePaths.lstatAsync(target)) && await RestorePaths.hasExactNameAsync(target)) {
        await run.guard.checkAsync(record.readPath());
        await RestorePaths.retryAsync(record.readPath(), () => rename(target, run.locationOf(record.readFrom())));
      }
    }
    else if (record.type === JournalRecordType.Created) {
      const target = run.locationOf(record.readPath());
      if (await RestorePaths.isEmptyFolderAsync(target) && await RestorePaths.hasExactNameAsync(target)) {
        await run.guard.checkAsync(record.readPath());
        await RestorePaths.retryAsync(record.readPath(), () => rmdir(target));
      }
    }
    else if (record.type === JournalRecordType.Removing) {
      if (Object.isNull(await RestorePaths.lstatAsync(run.locationOf(record.readPath()))))
        await RestoreRollback.makeFolderAsync(run, record.readPath());
    }
    else if (record.type === JournalRecordType.Aside)
      await this.moveBackAsync(run, run.script.stepAt(record.readStep()), records, missing);
  }

  private static asideOf(run: RestoreRun, record: JournalRecord): string | null {
    return record.type === JournalRecordType.Aside ? run.locationOf(run.script.stepAt(record.readStep()).readAside()) : null;
  }

  // Whether what the restore put in place still is only what the restore wrote: all of it, or a file's copy that a stop cut off,
  // which holds nothing, or the start of its staged item while that is there. No stop cuts a link off. Anything else is another program's change, which no checkpoint holds.
  private static async isAsPlacedAsync(run: RestoreRun, step: ScriptStep, record: JournalRecord, there: BigIntStats): Promise<boolean> {
    const location = run.locationOf(step.path);
    return await RestorePaths.holdsAsync(location, step.objectId, step.kind === PathKind.Link) ||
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

  // Whether a file moved aside that isn't there any more isn't at its own path either, or only as a copy the rollback made there.
  private static isGone(run: RestoreRun, step: ScriptStep, records: readonly JournalRecord[], there: BigIntStats | null): boolean {
    return Object.isNull(there) ? !run.script.folders.has(step.path)
      : RestoreRollback.copyIdsOf(records, JournalRecordType.Made, step.index).includes(RestorePaths.fileIdOf(there));
  }

  private async placeBackAsync(run: RestoreRun, step: ScriptStep, from: string, type: JournalRecordType, records: readonly JournalRecord[]): Promise<void> {
    const moving = await RestorePaths.lstatAsync(from);
    if (Object.isNull(moving))
      throw new StagedFileMissingException(step.path);
    await run.guard.checkAsync(step.path);
    await RestorePaths.placeAsync(step.path, from, moving, run.locationOf(step.path), RestorePathOccupiedException,
      copy => run.journal.appendAsync(JournalRecord.ofFile(type, step.index, RestorePaths.fileIdOf(copy))), this.hardLinkAsync, RestoreRollback.copyIdsOf(records, type, step.index));
    await run.guard.checkAsync(step.path);
  }

  private static async makeFolderAsync(run: RestoreRun, relativePath: string): Promise<void> {
    await run.journal.appendAsync(JournalRecord.ofPath(JournalRecordType.Made, relativePath));
    await run.guard.checkAsync(relativePath);
    await RestorePaths.retryAsync(relativePath, () => mkdir(run.locationOf(relativePath)));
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
      else if (RestoreRollback.isGone(run, step, records, there))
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
    const loaded = await this.loader.loadCheckpointAsync(run.store, run.script.before, Resources.neverCancelled);
    if (Object.isNull(loaded))
      return this.notStaged(run, Resources.beforeMissingReason);
    const { record, listing: before } = loaded;
    const staged: StagedStep[] = [];
    for (const step of missing) {
      const file = before.entryOf(step.path);
      if (!(file instanceof SideFile))
        return this.notStaged(run, Resources.formatNoContentReason(step.path));
      staged.push(new StagedStep(step, new StagedBlob(file.objectId, run.locationOf(`${step.readAside()}${Resources.temporarySuffix}`), file.kind, record.linkKindOf(step.path))));
    }
    const blobs = staged.map(t => t.blob);
    if (!RestorePaths.isFolder(await RestorePaths.lstatAsync(run.locationOf(run.script.staging)))) {
      await run.guard.checkAsync(run.script.staging);
      await mkdir(run.locationOf(run.script.staging));
    }
    await Promise.all(blobs.map(t => rm(t.location, { force: true })));
    await this.stager.stageAsync(run.store, blobs);
    return staged;
  }
}
