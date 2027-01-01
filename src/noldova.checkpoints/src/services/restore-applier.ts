/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";
import type { link } from "node:fs/promises";

import "@noldova/context.core";
import { CaptureMode } from "@noldova/checkpoints.protocol";

import { RestorePathChangedException } from "../exceptions/restore-path-changed.exception.ts";
import { RestorePathInTheWayException } from "../exceptions/restore-path-in-the-way.exception.ts";
import { RestoreStepException } from "../exceptions/restore-step.exception.ts";
import { StagedFileMissingException } from "../exceptions/staged-file-missing.exception.ts";
import { EntryKind } from "../models/entry-kind.ts";
import { JournalRecordType } from "../models/journal-record-type.ts";
import { JournalRecord } from "../models/journal-record.ts";
import type { RestoreRun } from "../models/restore-run.ts";
import type { RestoreScript } from "../models/restore-script.ts";
import type { ScriptStep } from "../models/script-step.ts";
import { WalkedEntry } from "../models/walked-entry.ts";
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import type { FolderWalker } from "./folder-walker.ts";
import { RelativePath } from "./relative-path.ts";
import { RestoreJournal } from "./restore-journal.ts";
import { RestoreLeftovers } from "./restore-leftovers.ts";
import { RestorePaths } from "./restore-paths.ts";

export class RestoreApplier {
  private readonly hardLinkAsync: typeof link;
  private readonly platform: string;
  private readonly walker: FolderWalker;

  public constructor(walker: FolderWalker, platform: string, hardLinkAsync: typeof link) {
    this.hardLinkAsync = hardLinkAsync;
    this.platform = platform;
    this.walker = walker;
  }

  public static actionsOf(script: RestoreScript): readonly JournalRecord[] {
    return [
      ...script.asideOrder.map(t => JournalRecord.ofStep(JournalRecordType.Aside, t.index)),
      ...script.create.map(t => JournalRecord.ofPath(JournalRecordType.Created, t)),
      ...script.steps.filter(t => !Object.isNull(t.stage)).map(t => JournalRecord.ofStep(JournalRecordType.Placing, t.index)),
      ...script.remove.map(t => JournalRecord.ofPath(JournalRecordType.Removing, t))
    ];
  }

  public async applyAsync(run: RestoreRun, records: readonly JournalRecord[]): Promise<void> {
    run.carryRenamed(records);
    let created: ReadonlySet<string | null> | null = null;
    const actions = RestoreApplier.actionsOf(run.script);
    let start = 0;
    actions.forEach((t, u) => {
      if (records.some(v => v.isSameAs(t)))
        start = u;
    });
    for (const action of actions.slice(start)) {
      const recorded = records.find(t => t.isSameAs(action)) ?? null;
      if (action.type === JournalRecordType.Aside)
        await this.moveAsideAsync(run, RestoreApplier.stepOf(run, action), Object.isNull(recorded));
      else if (action.type === JournalRecordType.Created)
        await RestoreApplier.createAsync(run, action.readPath(), records, Object.isNull(recorded));
      else if (action.type === JournalRecordType.Placing)
        await this.placeAsync(run, RestoreApplier.stepOf(run, action), records);
      else {
        created ??= await RestoreApplier.createdIdsAsync(run);
        await RestoreApplier.removeAsync(run, action.readPath(), created, Object.isNull(recorded));
      }
    }
  }

  public async findChangedAsync(run: RestoreRun): Promise<readonly WalkedEntry[] | null> {
    const changed: WalkedEntry[] = [];
    for (const step of run.script.asideOrder) {
      const location = run.locationOf(step.readAside());
      const stats = await RestorePaths.lstatAsync(location);
      if (Object.isNull(stats))
        continue;
      if (RestorePaths.isFolder(stats)) {
        const walk = await this.walker.walkAsync(location, CaptureMode.EveryFile, Resources.neverCancelled);
        if (Object.isNull(walk))
          continue;
        if (walk.repositoryPaths.length > 0)
          return null;
        for (const entry of walk.entries) {
          const now = await RestorePaths.lstatAsync(entry.location);
          if (!Object.isNull(now))
            changed.push(new WalkedEntry(RelativePath.join(step.path, entry.path), entry.location, entry.kind, now));
        }
        continue;
      }
      const kind = EntryKind.ofStats(this.platform, stats);
      if (!Object.isNull(kind) && !this.isAsBefore(run, step, stats))
        changed.push(new WalkedEntry(step.path, location, kind, stats));
    }
    return changed;
  }

  public static async flushAsync(run: RestoreRun): Promise<void> {
    const folders = new Set<string>(["", run.script.staging]);
    for (const changed of [...run.script.steps.map(t => t.path), ...run.script.create, ...run.script.remove])
      folders.add(RelativePath.parentOf(changed));
    for (const folder of run.script.create)
      folders.add(folder);
    for (const folder of folders)
      if (RestorePaths.isFolder(await RestorePaths.lstatAsync(run.locationOf(folder))))
        await RestoreJournal.syncFolderAsync(run.locationOf(folder));
  }

  // Removes each file and link moved aside that is still as the checkpoint taken before the restore has it, and keeps every other.
  public async removeAsideAsync(run: RestoreRun): Promise<void> {
    for (const step of run.script.asideOrder) {
      const aside = run.locationOf(step.readAside());
      const isRemoved = await RestorePaths.retryAsync(step.path, async () => {
        const stats = await RestorePaths.lstatAsync(aside);
        if (Object.isNull(stats))
          return true;
        if (RestorePaths.isFolder(stats) || !await this.isWhollyAsBeforeAsync(run, step, stats))
          return false;
        await run.guard.checkFolderAsync(run.script.staging, step.path);
        await DiskFiles.promises.unlink(aside);
        return true;
      });
      if (!isRemoved)
        await RestoreLeftovers.keepAnyAsync(run, step.path, aside);
    }
    await RestoreLeftovers.endAsync(run, true);
  }

  private static stepOf(run: RestoreRun, record: JournalRecord): ScriptStep {
    return run.script.stepAt(record.readStep());
  }

  private isAsBefore(run: RestoreRun, step: ScriptStep, stats: BigIntStats | null): boolean {
    if (!Object.isNull(stats) && RestorePaths.isFolder(stats))
      return run.script.folders.get(step.path) === RestorePaths.fileIdOf(stats);
    const entry = run.index.get(step.path);
    return !Object.isNull(stats) && !Object.isUndefined(entry) && EntryKind.ofStats(this.platform, stats) === entry.kind &&
      Number(stats.size) === entry.size && stats.mtimeNs === entry.modified && RestorePaths.fileIdOf(stats) === entry.fileId;
  }

  // Whether an item moved aside is as before, a file or link by its content too; one the system won't let the module read isn't.
  private async isWhollyAsBeforeAsync(run: RestoreRun, step: ScriptStep, stats: BigIntStats | null): Promise<boolean> {
    if (Object.isNull(stats) || !this.isAsBefore(run, step, stats) || RestorePaths.isFolder(stats))
      return this.isAsBefore(run, step, stats);
    const entry = run.index.get(step.path);
    return !Object.isUndefined(entry) && await Failures.recoverAsync(
      RestorePaths.retryAsync(step.path, () => RestorePaths.holdsAsync(run.locationOf(step.readAside()), stats, entry.objectId, entry.kind === EntryKind.Link)),
      t => t instanceof RestoreStepException, false);
  }

  private async moveAsideAsync(run: RestoreRun, step: ScriptStep, isNew: boolean): Promise<void> {
    if (isNew)
      await run.journal.appendAsync(JournalRecord.ofStep(JournalRecordType.Aside, step.index));
    const target = run.locationOf(step.path);
    const aside = run.locationOf(step.readAside());
    if (Object.isNull(await RestorePaths.lstatAsync(aside))) {
      if (Object.isNull(await RestorePaths.lstatAsync(target)))
        return;
      await RestorePaths.retryAsync(step.path, async () => {
        await run.checkAsync(step.path);
        await DiskFiles.promises.rename(target, aside);
      });
      await run.guard.checkAsync(step.path);
    }
    if (!await this.isWhollyAsBeforeAsync(run, step, await RestorePaths.lstatAsync(aside)))
      throw new RestorePathChangedException(step.path);
  }

  // A folder that is there already, as one that came along with the folder above it, isn't the restore's to remove, so no
  // record names it. One the system finds there under another name, as one that differs only by letter case, is a folder to
  // remove renamed, whatever it still holds; where the system tells the names apart, only an empty one is renamed.
  private static async createAsync(run: RestoreRun, relativePath: string, records: readonly JournalRecord[], isNew: boolean): Promise<void> {
    const target = run.locationOf(relativePath);
    const there = await RestorePaths.lstatAsync(target);
    const isThere = RestorePaths.isFolder(there);
    if (isThere && await RestorePaths.hasExactNameAsync(target))
      return;
    const twin = !Object.isNull(there) && isThere
      ? await RestoreApplier.findSameAsync(run, relativePath, RestorePaths.fileIdOf(there))
      : await RestoreApplier.findEmptyTwinAsync(run, relativePath);
    if (isNew)
      await run.journal.appendAsync(JournalRecord.ofPath(JournalRecordType.Created, relativePath));
    if (!Object.isNull(twin)) {
      const renamed = JournalRecord.renamed(relativePath, twin);
      await run.journal.appendAsync(renamed);
      await RestorePaths.retryAsync(relativePath, async () => {
        await run.guard.checkFolderAsync(twin, relativePath);
        await DiskFiles.promises.rename(run.locationOf(twin), target);
      });
      run.carryRenamed([renamed]);
      await run.guard.checkFolderAsync(relativePath);
      return;
    }
    if (!isThere) {
      await RestorePaths.retryAsync(relativePath, async () => {
        await run.guard.checkAsync(relativePath);
        await DiskFiles.promises.mkdir(target);
      });
      const fileId = await run.guard.renewAsync(relativePath);
      if (records.some(t => t.type === JournalRecordType.Renamed && t.path === relativePath)) {
        await run.journal.appendAsync(JournalRecord.created(relativePath, fileId));
        await run.guard.checkFolderAsync(relativePath);
      }
    }
  }

  // The folder to remove that the system finds at a path as well, by its file id, since systems differ in which letters
  // they take for the same. Those of the same lower-case name come first, since it is nearly always one of them.
  private static async findSameAsync(run: RestoreRun, relativePath: string, fileId: string): Promise<string | null> {
    const depth = relativePath.split(Resources.relativePathSeparator).length;
    const folders = run.script.remove.filter(t => t !== relativePath && t.split(Resources.relativePathSeparator).length === depth);
    const isTwin = (folder: string): boolean => folder.toLowerCase() === relativePath.toLowerCase();
    for (const folder of [...folders.filter(t => isTwin(t)), ...folders.filter(t => !isTwin(t))])
      if (await RestorePaths.folderIdAsync(run.locationOf(folder)) === fileId)
        return folder;
    return null;
  }

  private static async findEmptyTwinAsync(run: RestoreRun, relativePath: string): Promise<string | null> {
    const twin = run.script.remove.find(t => t !== relativePath && t.toLowerCase() === relativePath.toLowerCase());
    return !Object.isUndefined(twin) && await RestorePaths.isEmptyFolderAsync(run.locationOf(twin)) ? twin : null;
  }

  private static async createdIdsAsync(run: RestoreRun): Promise<ReadonlySet<string | null>> {
    const ids = new Set<string | null>();
    for (const folder of run.script.create)
      ids.add(await RestorePaths.folderIdAsync(run.locationOf(folder)));
    return ids;
  }

  private async placeAsync(run: RestoreRun, step: ScriptStep, records: readonly JournalRecord[]): Promise<void> {
    const ids = RestoreApplier.placedIdsOf(records, step.index);
    const stage = run.locationOf(step.readStage());
    const target = run.locationOf(step.path);
    const staged = await RestorePaths.lstatAsync(stage);
    if (Object.isNull(staged)) {
      const there = await RestorePaths.lstatAsync(target);
      if (!Object.isNull(there) && ids.includes(RestorePaths.fileIdOf(there)))
        return;
      throw new StagedFileMissingException(step.path);
    }
    if (ids.length === 0)
      await run.journal.appendAsync(JournalRecord.ofFile(JournalRecordType.Placing, step.index, RestorePaths.fileIdOf(staged)));
    await RestorePaths.placeAsync(step.path, stage, staged, target, RestorePathInTheWayException,
      async copy => await run.journal.appendAsync(JournalRecord.ofFile(JournalRecordType.Placed, step.index, RestorePaths.fileIdOf(copy))),
      this.hardLinkAsync, ids, () => run.checkAsync(step.path));
    await run.guard.checkAsync(step.path);
  }

  private static placedIdsOf(records: readonly JournalRecord[], step: number): readonly (string | null)[] {
    return records.filter(t => t.step === step && (t.type === JournalRecordType.Placing || t.type === JournalRecordType.Placed)).map(t => t.fileId);
  }

  // A folder to remove that is one the restore puts back under another name stays, by its file id.
  private static async removeAsync(run: RestoreRun, relativePath: string, created: ReadonlySet<string | null>, isNew: boolean): Promise<void> {
    if (isNew)
      await run.journal.appendAsync(JournalRecord.ofPath(JournalRecordType.Removing, relativePath));
    const target = run.locationOf(relativePath);
    if (!await RestorePaths.isEmptyFolderAsync(target) || !await RestorePaths.hasExactNameAsync(target) ||
      created.has(await RestorePaths.folderIdAsync(target)))
      return;
    await RestorePaths.retryAsync(relativePath, async () => {
      await run.guard.checkAsync(relativePath);
      await DiskFiles.promises.rmdir(target);
    });
  }
}
