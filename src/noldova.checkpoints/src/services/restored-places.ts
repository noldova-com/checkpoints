/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";

import { JournalRecordType } from "../models/journal-record-type.ts";
import type { RestoreRun } from "../models/restore-run.ts";
import { RelativePath } from "./relative-path.ts";
import { RestorePaths } from "./restore-paths.ts";

// Tells where on the disk the paths of a restore's script are now. A folder the restore gave another name, in other letter case, may have its
// old one back, wherever an undo came to, so each folder is looked up once, from the top. Where the system tells the names apart, a folder
// in another one with a new name was moved there, so it may also be back in the old one. There another program may also have made the other name
// meanwhile, so the folder the restore renamed is told by its file id, and by its name only when it is gone.
export class RestoredPlaces {
  private readonly oldPaths: ReadonlyMap<string, string>;
  private readonly places: Map<string, string | null> = new Map([["", ""]]);
  private readonly run: RestoreRun;

  public constructor(run: RestoreRun) {
    this.oldPaths = new Map(run.journal.records.filter(t => t.type === JournalRecordType.Renamed).map(t => [t.readPath(), t.readFrom()]));
    this.run = run;
  }

  // Gives null when a folder above the path isn't one in the restored folder, as a link leads to files that aren't in it.
  public async findAsync(relativePath: string): Promise<string | null> {
    return await this.findInAsync(RelativePath.parentOf(relativePath), relativePath);
  }

  private async findInAsync(relativeFolder: string, named: string): Promise<string | null> {
    const folder = await this.folderAsync(relativeFolder);
    return Object.isNull(folder) ? null : RelativePath.join(folder, path.posix.basename(named));
  }

  private async folderAsync(relativePath: string): Promise<string | null> {
    const known = this.places.get(relativePath);
    if (!Object.isUndefined(known))
      return known;
    const place = await this.lookUpAsync(relativePath);
    this.places.set(relativePath, place);
    return place;
  }

  private async lookUpAsync(relativePath: string): Promise<string | null> {
    const named = await this.findAsync(relativePath);
    const oldPath = this.oldPaths.get(relativePath);
    if (Object.isUndefined(oldPath))
      return await this.isFolderAsync(named) ? named : null;
    const beside = await this.findInAsync(RelativePath.parentOf(relativePath), oldPath);
    const fileId = this.run.script.folders.get(oldPath);
    let place: string | null = null;
    for (const candidate of [named, beside, await this.findAsync(oldPath)]) {
      if (Object.isNull(candidate) || !await this.isFolderAsync(candidate) || !await RestorePaths.hasExactNameAsync(this.run.locationOf(candidate)))
        continue;
      if (await RestorePaths.folderIdAsync(this.run.locationOf(candidate)) === fileId)
        return candidate;
      place ??= candidate;
    }
    return place;
  }

  private async isFolderAsync(relativePath: string | null): Promise<boolean> {
    return !Object.isNull(relativePath) && RestorePaths.isFolder(await RestorePaths.lstatAsync(this.run.locationOf(relativePath)));
  }
}
