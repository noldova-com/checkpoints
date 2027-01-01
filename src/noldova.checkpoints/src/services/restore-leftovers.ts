/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats, Dirent } from "node:fs";
import path from "node:path";

import "@noldova/context.core";
import { FilesNotPutBack, PathKind } from "@noldova/checkpoints.protocol";

import { DepthOrder } from "../models/depth-order.ts";
import { JournalRecordType } from "../models/journal-record-type.ts";
import { JournalRecord } from "../models/journal-record.ts";
import type { RestoreRun } from "../models/restore-run.ts";
import type { ScriptStep } from "../models/script-step.ts";
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import { RelativePath } from "./relative-path.ts";
import { RestoreJournal } from "./restore-journal.ts";
import { RestoreMark } from "./restore-mark.ts";
import { RestorePaths } from "./restore-paths.ts";
import { RestoredPlaces } from "./restored-places.ts";

// What a restore can't put in its place and no one may lose. Each such item waits, under the path it had, in a folder inside the
// restore's own, and that folder moves out beside the person's files in one rename as the restore ends, so a stop never splits it.
export class RestoreLeftovers {
  // Keeps the item at a location under the path it had, never over another: an item whose path is taken goes to the next folder.
  public static async keepAsync(run: RestoreRun, relativePath: string, location: string): Promise<void> {
    let to = RestoreLeftovers.keptAt(run, 1, relativePath);
    for (let folder = 2; !await RestoreLeftovers.isFreeAsync(to); folder++)
      to = RestoreLeftovers.keptAt(run, folder, relativePath);
    await RestoreLeftovers.removeAsync(run, relativePath, () => DiskFiles.promises.rename(location, to));
  }

  // Keeps the item at a location if there is one, but for folders with nothing in them, which it removes.
  public static async keepAnyAsync(run: RestoreRun, relativePath: string, location: string): Promise<void> {
    const stats = await RestorePaths.lstatAsync(location);
    if (Object.isNull(stats))
      return;
    await run.guard.checkFolderAsync(run.script.staging, relativePath);
    if (RestorePaths.isFolder(stats) && await RestoreLeftovers.removeEmptyAsync(run, relativePath, location))
      return;
    await RestoreLeftovers.keepAsync(run, relativePath, location);
  }

  public static async isKeptAsync(run: RestoreRun, relativePath: string): Promise<boolean> {
    for (let folder = 1; !Object.isNull(await RestorePaths.lstatAsync(RestoreLeftovers.keptAt(run, folder, ""))); folder++)
      if (!Object.isNull(await RestorePaths.lstatAsync(RestoreLeftovers.keptAt(run, folder, relativePath))))
        return true;
    for (const folder of await RestoreLeftovers.movedOutAsync(run))
      if (!Object.isNull(await RestorePaths.lstatAsync(run.locationOf(RelativePath.join(folder, relativePath)))))
        return true;
    return false;
  }

  // The folders of files not put back that moved out, now or before a stop, and the files in each. One that can't be listed is
  // still named. After an undo the restored folder itself comes last, with the files that stay in it though nothing was there before.
  public static async listAsync(run: RestoreRun): Promise<readonly FilesNotPutBack[]> {
    const folders = await Promise.all((await RestoreLeftovers.movedOutAsync(run)).map(async t =>
      new FilesNotPutBack(t, await Failures.recoverAsync(RestoreLeftovers.filesOfAsync(run.locationOf(t)), u => u instanceof Error, []))));
    const stayed = await RestoreLeftovers.stayedAsync(run);
    return stayed.length === 0 ? folders : [...folders, new FilesNotPutBack(Resources.currentFolderName, stayed)];
  }

  // The folders at a folder's root that may be a restore's own, told by their names, for when no journal says which one is.
  public static async ownFoldersAsync(folder: string): Promise<readonly string[]> {
    const entries = await Failures.recoverAsync(DiskFiles.promises.readdir(folder, { withFileTypes: true }), t => Failures.isAbsent(t), []);
    return entries.filter(t => t.isDirectory() && Resources.stagingPattern.test(t.name)).map(t => t.name);
  }

  // Ends the restore's own folder: removes each staged item that is as the restore wrote it, keeps anything else, moves what is
  // kept out beside the person's files, and removes the folder, which is empty then. A restore that never began to change the
  // folder may have stopped while it wrote a staged item, so there none is compared. Its mark goes last, just before the folder.
  public static async endAsync(run: RestoreRun, isWritten: boolean): Promise<void> {
    await RestoreLeftovers.rescueAsync(run, isWritten);
    await RestoreLeftovers.removeOwnAsync(run);
  }

  // Removes the restore's own folder once nothing of anyone's is in it any more.
  public static async removeOwnAsync(run: RestoreRun): Promise<void> {
    const staging = run.script.staging;
    if (!RestorePaths.isFolder(await RestorePaths.lstatAsync(run.locationOf(staging))))
      return;
    await RestoreLeftovers.removeAsync(run, staging, () => DiskFiles.promises.rm(RestoreMark.locationOf(run.folder, run.script), { force: true }));
    await RestoreLeftovers.removeAsync(run, staging, () => DiskFiles.promises.rmdir(run.locationOf(staging)));
  }

  // Empties the restore's own folder but for its mark, as endAsync does, so what may not be lost is out of it.
  public static async rescueAsync(run: RestoreRun, isWritten: boolean): Promise<void> {
    const staging = run.script.staging;
    if (!RestorePaths.isFolder(await RestorePaths.lstatAsync(run.locationOf(staging))))
      return;
    for (const step of run.script.steps) {
      if (!Object.isNull(step.aside)) {
        await RestoreLeftovers.keepAnyAsync(run, step.path, run.locationOf(step.aside));
        await RestoreLeftovers.removeAsync(run, step.path, () =>
          DiskFiles.promises.rm(run.locationOf(`${step.readAside()}${Resources.temporarySuffix}`), { force: true }));
      }
      if (!Object.isNull(step.stage))
        await RestoreLeftovers.endStageAsync(run, step, run.locationOf(step.stage), isWritten);
    }
    const isKept = (name: string): boolean => Resources.notPutBackPattern.test(name);
    const isOwnMark = !isWritten || await RestoreMark.isWholeAsync(run);
    for (const name of (await DiskFiles.promises.readdir(run.locationOf(staging))).filter(t => !isKept(t) && !(isOwnMark && t === Resources.restoreMarkFile)))
      await RestoreLeftovers.keepAnyAsync(run, name, run.locationOf(RelativePath.join(staging, name)));
    for (const name of (await DiskFiles.promises.readdir(run.locationOf(staging))).filter(isKept))
      await RestoreLeftovers.moveOutAsync(run, run.locationOf(RelativePath.join(staging, name)));
  }

  // Removes something from the restore's own folder, which each try checks to be that folder still.
  private static async removeAsync(run: RestoreRun, relativePath: string, remove: () => Promise<void>): Promise<void> {
    await RestorePaths.retryAsync(relativePath, async () => {
      await run.guard.checkFolderAsync(run.script.staging, relativePath);
      await remove();
    });
  }

  private static keptAt(run: RestoreRun, folder: number, relativePath: string): string {
    return RestorePaths.locationOf(run.locationOf(RelativePath.join(run.script.staging, Resources.formatNotPutBack(folder))), relativePath);
  }

  private static async isFreeAsync(location: string): Promise<boolean> {
    return await Failures.recoverAsync(DiskFiles.promises.mkdir(path.dirname(location), { recursive: true }).then(async () => Object.isNull(await RestorePaths.lstatAsync(location))),
      t => Failures.hasCode(t, Resources.takenCodes), false);
  }

  // The files that stay, after the restore was undone, at paths where it had put something and that held nothing before it: another program
  // saved them, or they are copies of the restore's own that were cut off, which nothing tells apart.
  // What is still the restore's own isn't one, nor is a file put back that the system also finds there, as under a name in other letter case;
  // a name of its own for the same file, a hard link, is one. Each is named by the path it has now, after the folders got their names back.
  private static async stayedAsync(run: RestoreRun): Promise<readonly string[]> {
    if (!run.journal.records.some(t => t.type === JournalRecordType.RollingBack))
      return [];
    const placed = run.journal.records.filter(t => t.type === JournalRecordType.Placing || t.type === JournalRecordType.Placed);
    const placedSteps = new Set(placed.map(t => t.step));
    const places = new RestoredPlaces(run);
    const before = new Set(run.script.asideOrder.map(t => t.path));
    const back = new Set<string>();
    for (const step of run.script.asideOrder) {
      const stats = await RestoreLeftovers.lstatAtAsync(run, await places.findAsync(step.path));
      if (!Object.isNull(stats))
        back.add(RestorePaths.fileIdOf(stats));
    }
    const stayed: string[] = [];
    for (const step of run.script.steps.filter(t => Object.isNull(t.aside) && placedSteps.has(t.index))) {
      const at = await places.findAsync(step.path);
      const there = await RestoreLeftovers.lstatAtAsync(run, at);
      if (Object.isNull(at) || Object.isNull(there) || RestorePaths.isFolder(there) || before.has(at) ||
        (back.has(RestorePaths.fileIdOf(there)) && !await RestoreLeftovers.isNamedSoAsync(run, at)))
        continue;
      const location = run.locationOf(at);
      const isOwn = placed.some(t => t.step === step.index && t.fileId === RestorePaths.fileIdOf(there)) &&
        await RestorePaths.holdsAsync(location, there, step.objectId, step.kind === PathKind.Link);
      if (!isOwn)
        stayed.push(at);
    }
    return stayed.sort();
  }

  private static async lstatAtAsync(run: RestoreRun, relativePath: string | null): Promise<BigIntStats | null> {
    return Object.isNull(relativePath) ? null : await RestorePaths.lstatAsync(run.locationOf(relativePath));
  }

  // Whether each folder lists a path's names just as they are written, so it isn't another spelling the system takes for the same.
  private static async isNamedSoAsync(run: RestoreRun, relativePath: string): Promise<boolean> {
    for (const named of [relativePath, ...RelativePath.foldersAbove([relativePath])])
      if (!await RestorePaths.hasExactNameAsync(run.locationOf(named)))
        return false;
    return true;
  }

  // The journal names a folder before it moves out, so the one there counts only while it is that folder.
  private static async movedOutAsync(run: RestoreRun): Promise<readonly string[]> {
    const moved = new Map(run.journal.records.filter(t => t.type === JournalRecordType.MovedOut).map(t => [t.readPath(), t.fileId]));
    const there: string[] = [];
    for (const [folder, fileId] of moved) {
      const stats = await RestorePaths.lstatAsync(run.locationOf(folder));
      if (!Object.isNull(stats) && RestorePaths.fileIdOf(stats) === fileId)
        there.push(folder);
    }
    return there;
  }

  private static async filesOfAsync(location: string): Promise<readonly string[]> {
    const entries = await DiskFiles.promises.readdir(location, { recursive: true, withFileTypes: true });
    return entries.filter(t => !t.isDirectory()).map(t => RestoreLeftovers.pathOf(location, t)).sort();
  }

  private static pathOf(location: string, entry: Dirent): string {
    return path.relative(location, path.join(entry.parentPath, entry.name)).split(path.sep).join(Resources.relativePathSeparator);
  }

  private static async removeEmptyAsync(run: RestoreRun, relativePath: string, location: string): Promise<boolean> {
    const entries = await DiskFiles.promises.readdir(location, { recursive: true, withFileTypes: true });
    if (entries.some(t => !t.isDirectory()))
      return false;
    const folders = entries.map(t => RestoreLeftovers.pathOf(location, t));
    for (const folder of DepthOrder.DeepestFirst.sort(folders))
      await RestoreLeftovers.removeAsync(run, relativePath, () => DiskFiles.promises.rmdir(RestorePaths.locationOf(location, folder)));
    await RestoreLeftovers.removeAsync(run, relativePath, () => DiskFiles.promises.rmdir(location));
    return true;
  }

  // A staged item still there is one the restore never placed, or one a stop left beside the hard link it placed, which holds the
  // same item under its own name. Each try to remove it looks at it again, since another program may have saved it between two. Once the
  // restore began to place it, the journal says which item it was, so one that took its name since then is kept.
  private static async endStageAsync(run: RestoreRun, step: ScriptStep, stage: string, isWritten: boolean): Promise<void> {
    const found = await RestorePaths.lstatAsync(stage);
    if (Object.isNull(found))
      return;
    const own = run.journal.records.find(t => t.type === JournalRecordType.Placing && t.step === step.index)?.fileId ?? RestorePaths.fileIdOf(found);
    const isRemoved = await RestorePaths.retryAsync(step.path, async () => {
      const staged = await RestorePaths.lstatAsync(stage);
      const there = await RestorePaths.lstatAsync(run.locationOf(step.path));
      if (Object.isNull(staged) || RestorePaths.fileIdOf(staged) !== own)
        return false;
      const isLinked = !Object.isNull(there) && RestorePaths.fileIdOf(there) === RestorePaths.fileIdOf(staged);
      if (!isLinked && !await (isWritten ? RestorePaths.holdsAsync(stage, staged, step.objectId, step.kind === PathKind.Link) : RestorePaths.isUnchanged(found, staged)))
        return false;
      await run.guard.checkFolderAsync(run.script.staging, step.path);
      await DiskFiles.promises.unlink(stage);
      return true;
    });
    if (!isRemoved)
      await RestoreLeftovers.keepAnyAsync(run, step.path, stage);
  }

  private static async moveOutAsync(run: RestoreRun, kept: string): Promise<void> {
    if (await RestoreLeftovers.removeEmptyAsync(run, Resources.formatNotPutBack(1), kept))
      return;
    let folder = 1;
    while (!Object.isNull(await RestorePaths.lstatAsync(run.locationOf(Resources.formatNotPutBack(folder)))))
      folder++;
    const stats = await DiskFiles.promises.lstat(kept, { bigint: true });
    await run.journal.appendAsync(JournalRecord.movedOut(Resources.formatNotPutBack(folder), RestorePaths.fileIdOf(stats)));
    await RestoreLeftovers.removeAsync(run, Resources.formatNotPutBack(folder), () =>
      DiskFiles.promises.rename(kept, run.locationOf(Resources.formatNotPutBack(folder))));
    await RestoreJournal.syncFolderAsync(run.folder);
  }
}
