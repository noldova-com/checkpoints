/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { mkdir, readdir, rename, rm, rmdir, unlink } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { PathKind } from "@noldova/checkpoints.protocol";

import { DepthOrder } from "../models/depth-order.ts";
import type { RestoreRun } from "../models/restore-run.ts";
import type { ScriptStep } from "../models/script-step.ts";
import { Resources } from "../resources.ts";
import { Failures } from "./failures.ts";
import { RelativePath } from "./relative-path.ts";
import { RestoreJournal } from "./restore-journal.ts";
import { RestorePaths } from "./restore-paths.ts";

// What a restore can't put in its place and no one may lose. Each such item waits, under the path it had, in a folder inside the
// restore's own, and that folder moves out beside the person's files in one rename as the restore ends, so a stop never splits it.
export class RestoreLeftovers {
  // Keeps the item at a location under the path it had, never over another: an item whose path is taken goes to the next folder.
  public static async keepAsync(run: RestoreRun, relativePath: string, location: string): Promise<void> {
    let to = RestoreLeftovers.keptAt(run, 1, relativePath);
    for (let folder = 2; !await RestoreLeftovers.isFreeAsync(to); folder++)
      to = RestoreLeftovers.keptAt(run, folder, relativePath);
    await RestorePaths.retryAsync(relativePath, () => rename(location, to));
  }

  // Keeps the item at a location if there is one, but for folders with nothing in them, which it removes.
  public static async keepAnyAsync(run: RestoreRun, relativePath: string, location: string): Promise<void> {
    const stats = await RestorePaths.lstatAsync(location);
    if (Object.isNull(stats) || (RestorePaths.isFolder(stats) && await RestoreLeftovers.removeEmptyAsync(relativePath, location)))
      return;
    await RestoreLeftovers.keepAsync(run, relativePath, location);
  }

  public static async isKeptAsync(run: RestoreRun, relativePath: string): Promise<boolean> {
    for (let folder = 1; !Object.isNull(await RestorePaths.lstatAsync(RestoreLeftovers.keptAt(run, folder, ""))); folder++)
      if (!Object.isNull(await RestorePaths.lstatAsync(RestoreLeftovers.keptAt(run, folder, relativePath))))
        return true;
    return false;
  }

  // Ends the restore's own folder: removes each staged item that is as the restore wrote it, keeps anything else, moves what is
  // kept out beside the person's files, and removes the folder, which is empty then. A restore that never began to change the
  // folder may have stopped while it wrote a staged item, so there none is compared.
  public static async endAsync(run: RestoreRun, isWritten: boolean): Promise<void> {
    const staging = run.script.staging;
    if (!RestorePaths.isFolder(await RestorePaths.lstatAsync(run.locationOf(staging))))
      return;
    for (const step of run.script.steps) {
      if (!Object.isNull(step.aside)) {
        await RestoreLeftovers.keepAnyAsync(run, step.path, run.locationOf(step.aside));
        await RestorePaths.retryAsync(step.path, () => rm(run.locationOf(`${step.readAside()}${Resources.temporarySuffix}`), { force: true }));
      }
      if (!Object.isNull(step.stage))
        await RestoreLeftovers.endStageAsync(run, step, run.locationOf(step.stage), isWritten);
    }
    const isKept = (name: string): boolean => Resources.notPutBackPattern.test(name);
    for (const name of (await readdir(run.locationOf(staging))).filter(t => !isKept(t)))
      await RestoreLeftovers.keepAnyAsync(run, name, run.locationOf(RelativePath.join(staging, name)));
    for (const name of (await readdir(run.locationOf(staging))).filter(isKept))
      await RestoreLeftovers.moveOutAsync(run, run.locationOf(RelativePath.join(staging, name)));
    await RestorePaths.retryAsync(staging, () => rmdir(run.locationOf(staging)));
  }

  private static keptAt(run: RestoreRun, folder: number, relativePath: string): string {
    return RestorePaths.locationOf(run.locationOf(RelativePath.join(run.script.staging, Resources.formatNotPutBack(folder))), relativePath);
  }

  private static async isFreeAsync(location: string): Promise<boolean> {
    return await Failures.recoverAsync(mkdir(path.dirname(location), { recursive: true }).then(async () => Object.isNull(await RestorePaths.lstatAsync(location))),
      t => Failures.hasCode(t, Resources.takenCodes), false);
  }

  private static async removeEmptyAsync(relativePath: string, location: string): Promise<boolean> {
    const entries = await readdir(location, { recursive: true, withFileTypes: true });
    if (entries.some(t => !t.isDirectory()))
      return false;
    const folders = entries.map(t => path.relative(location, path.join(t.parentPath, t.name)).split(path.sep).join(Resources.relativePathSeparator));
    for (const folder of DepthOrder.DeepestFirst.sort(folders))
      await RestorePaths.retryAsync(relativePath, () => rmdir(RestorePaths.locationOf(location, folder)));
    await RestorePaths.retryAsync(relativePath, () => rmdir(location));
    return true;
  }

  // A staged item still there is one the restore never placed, or one a stop left beside the hard link it placed, which holds the
  // same item under its own name.
  private static async endStageAsync(run: RestoreRun, step: ScriptStep, stage: string, isWritten: boolean): Promise<void> {
    const staged = await RestorePaths.lstatAsync(stage);
    if (Object.isNull(staged))
      return;
    const there = await RestorePaths.lstatAsync(run.locationOf(step.path));
    const isLinked = !Object.isNull(there) && RestorePaths.fileIdOf(there) === RestorePaths.fileIdOf(staged);
    if (!isWritten || isLinked || await RestorePaths.retryAsync(step.path, () => RestorePaths.holdsAsync(stage, step.objectId, step.kind === PathKind.Link)))
      await RestorePaths.retryAsync(step.path, () => unlink(stage));
    else
      await RestoreLeftovers.keepAnyAsync(run, step.path, stage);
  }

  private static async moveOutAsync(run: RestoreRun, kept: string): Promise<void> {
    if (await RestoreLeftovers.removeEmptyAsync(Resources.formatNotPutBack(1), kept))
      return;
    let folder = 1;
    while (!Object.isNull(await RestorePaths.lstatAsync(run.locationOf(Resources.formatNotPutBack(folder)))))
      folder++;
    await run.guard.checkAsync(Resources.formatNotPutBack(folder));
    await RestorePaths.retryAsync(Resources.formatNotPutBack(folder), () => rename(kept, run.locationOf(Resources.formatNotPutBack(folder))));
    await RestoreJournal.syncFolderAsync(run.folder);
  }
}
